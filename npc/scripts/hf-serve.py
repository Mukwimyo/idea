"""transformers 모델을 OpenAI 호환 /v1/chat/completions로 띄우는 작은 시험용 서버 (D-019, D-002 시험).

Ollama가 지원하지 않는 모델(HyperCLOVA X SEED)이나 학습한 LoRA 어댑터를
scripts/model-eval.ts로 평가할 때 쓴다. 한 번에 요청 하나만 처리한다.

사용 (D:\\DevTools\\ml\\venv의 Python):
  python scripts/hf-serve.py naver-hyperclovax/HyperCLOVAX-SEED-Think-14B --port 8001 --skip-reasoning
  python scripts/hf-serve.py kakaocorp/kanana-1.5-8b-instruct-2505 --llama3 --port 8002   # 학습 전 기준
  python scripts/hf-serve.py kakaocorp/kanana-1.5-8b-instruct-2505 --llama3 --adapter data/finetune/lora/<이름> --port 8002
평가: LLM_BASE_URL=http://127.0.0.1:8001/v1 npx tsx scripts/model-eval.ts <모델 이름>
"""

import argparse
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)에서 한글·기호 출력
sys.path.insert(0, str(Path(__file__).resolve().parent / "finetune"))
from llama3_format import render_prompt  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("model")
parser.add_argument("--adapter", help="LoRA 어댑터 폴더 (peft)")
parser.add_argument("--port", type=int, default=8001)
parser.add_argument("--bits", type=int, choices=[4, 8, 16], default=4)
parser.add_argument("--skip-reasoning", action="store_true", help="HyperCLOVA X: 생각 없이 바로 답한다")
parser.add_argument("--stop", action="append", default=[], help="추가 멈춤 문자열")
parser.add_argument(
    "--llama3",
    action="store_true",
    help="Kanana: 공식 템플릿 대신 학습·Ollama와 같은 Llama 3 형식(scripts/finetune/llama3_format.py)",
)
args = parser.parse_args()

quant = None
if args.bits == 4:
    quant = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.bfloat16,
        bnb_4bit_use_double_quant=True,
    )
elif args.bits == 8:
    quant = BitsAndBytesConfig(load_in_8bit=True)

tokenizer = AutoTokenizer.from_pretrained(args.model)
model = AutoModelForCausalLM.from_pretrained(
    args.model,
    device_map="cuda:0",
    dtype=torch.bfloat16,
    quantization_config=quant,
)
if args.adapter:
    from peft import PeftModel

    model = PeftModel.from_pretrained(model, args.adapter)
model.eval()
print(f"불러옴: {args.model} ({args.bits}비트), GPU {torch.cuda.memory_allocated() / 2**30:.1f}GB", flush=True)

template_kwargs = {"skip_reasoning": True} if args.skip_reasoning else {}
stop_strings = ["<|endofturn|>", "<|stop|>", "<|im_end|>", "<|eot_id|>", *args.stop]
lock = Lock()


def complete(body: dict) -> dict:
    messages = [{"role": m["role"], "content": m["content"]} for m in body["messages"]]
    if args.llama3:
        inputs = tokenizer(render_prompt(messages), add_special_tokens=False, return_tensors="pt").to(model.device)
    else:
        inputs = tokenizer.apply_chat_template(
            messages, add_generation_prompt=True, return_dict=True, return_tensors="pt", **template_kwargs
        ).to(model.device)
    temperature = float(body.get("temperature", 0.7))
    sampling = (
        {"do_sample": True, "temperature": temperature, "top_p": float(body.get("top_p", 1.0))}
        if temperature > 0
        else {"do_sample": False}
    )
    started = time.perf_counter()
    with lock, torch.inference_mode():
        output = model.generate(
            **inputs,
            max_new_tokens=int(body.get("max_tokens", 300)),
            stop_strings=stop_strings + list(body.get("stop") or []),
            tokenizer=tokenizer,
            pad_token_id=tokenizer.pad_token_id or tokenizer.eos_token_id,
            **sampling,
        )
    new_tokens = output[0][inputs["input_ids"].shape[1] :]
    text = tokenizer.decode(new_tokens, skip_special_tokens=True)
    finished = any(text.endswith(s) for s in stop_strings) or (
        len(new_tokens) < int(body.get("max_tokens", 300))
    )
    for s in stop_strings:
        text = text.split(s)[0]
    return {
        "id": f"hf-{int(started * 1000)}",
        "object": "chat.completion",
        "model": body.get("model") or args.model,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text.strip()},
                "finish_reason": "stop" if finished else "length",
            }
        ],
        "usage": {
            "prompt_tokens": int(inputs["input_ids"].shape[1]),
            "completion_tokens": int(len(new_tokens)),
        },
    }


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, payload: dict) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        if self.path.rstrip("/").endswith("/models"):
            self._send(200, {"object": "list", "data": [{"id": args.model, "object": "model"}]})
        else:
            self._send(404, {"error": {"message": "없는 경로"}})

    def do_POST(self) -> None:
        if not self.path.rstrip("/").endswith("/chat/completions"):
            self._send(404, {"error": {"message": "없는 경로"}})
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            self._send(200, complete(body))
        except Exception as error:  # 시험용 서버: 오류를 그대로 돌려준다
            self._send(500, {"error": {"message": str(error)}})

    def log_message(self, *_: object) -> None:
        pass


ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
