"""D-019-C Kanana QLoRA 학습.

scripts/finetune-data.ts가 만든 JSONL({messages, target, meta})로 LoRA 어댑터를 학습한다.
대화 형식은 Ollama에서 쓰는 cookieshake Q4 템플릿과 같게 만든다(D-018-B: 기본 system 블록 없음).
손실은 목표 대사(assistant) 토큰에만 건다.

사용 (D:\\DevTools\\ml\\venv의 Python, HF_HOME=D:\\DevTools\\ml\\hf-home):
  python scripts/finetune/train.py data/finetune/a.jsonl data/finetune/b.jsonl --out D:\\DevTools\\ml\\out\\lora-1
  python scripts/finetune/train.py ... --dry-run   # 형식·토큰 수만 확인
"""

import argparse
import json
import sys
import random
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)에서 한글·기호 출력

parser = argparse.ArgumentParser()
parser.add_argument("data", nargs="+", help="학습 JSONL 파일")
parser.add_argument("--base", default="kakaocorp/kanana-1.5-8b-instruct-2505")
parser.add_argument("--out", required=True, help="어댑터 저장 폴더")
parser.add_argument("--epochs", type=float, default=2)
parser.add_argument("--lr", type=float, default=1e-4)
parser.add_argument("--rank", type=int, default=16)
parser.add_argument("--max-len", type=int, default=3072, help="이보다 긴 예시는 뺀다")
parser.add_argument("--batch", type=int, default=1)
parser.add_argument("--accum", type=int, default=8)
parser.add_argument("--holdout", type=float, default=0.05, help="검증용으로 떼어 둘 비율")
parser.add_argument("--exclude", action="append", default=[], help="뺄 예시 번호 파일. 데이터와 같은 이름에 .exclude(예: data/finetune/<시각>.exclude), 한 줄에 Markdown 예시 번호 하나")
parser.add_argument("--seed", type=int, default=7)
parser.add_argument("--save-steps", type=int, default=20, help="체크포인트 저장 간격(스텝). 중단되면 --out의 마지막 체크포인트에서 이어 한다")
parser.add_argument("--dry-run", action="store_true")
args = parser.parse_args()

sys.path.insert(0, str(Path(__file__).resolve().parent))
from llama3_format import EOT, render_prompt  # noqa: E402


def load_examples() -> list[dict]:
    excluded: set[tuple[str, int]] = set()
    for path in args.exclude:
        name = Path(path).stem
        for line in Path(path).read_text(encoding="utf-8").split():
            excluded.add((name, int(line)))
    examples = []
    for path in args.data:
        name = Path(path).stem
        for number, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), start=1):
            if line.strip() and (name, number) not in excluded:
                examples.append(json.loads(line))
    return examples


random.seed(args.seed)
examples = load_examples()
random.shuffle(examples)

from transformers import AutoTokenizer  # noqa: E402

tokenizer = AutoTokenizer.from_pretrained(args.base)
if tokenizer.pad_token is None:
    tokenizer.pad_token = tokenizer.eos_token


def encode(example: dict) -> dict | None:
    prompt = tokenizer(render_prompt(example["messages"]), add_special_tokens=False)["input_ids"]
    answer = tokenizer(example["target"] + EOT, add_special_tokens=False)["input_ids"]
    if len(prompt) + len(answer) > args.max_len:
        return None
    return {
        "input_ids": prompt + answer,
        "attention_mask": [1] * (len(prompt) + len(answer)),
        "labels": [-100] * len(prompt) + answer,
    }


encoded = [item for item in map(encode, examples) if item is not None]
holdout = max(1, int(len(encoded) * args.holdout)) if len(encoded) > 20 else 0
train, valid = encoded[holdout:], encoded[:holdout]
lengths = sorted(len(item["input_ids"]) for item in encoded)
print(
    f"예시 {len(examples)}개 → 사용 {len(encoded)}개(너무 긴 것 {len(examples) - len(encoded)}개 제외), "
    f"학습 {len(train)} / 검증 {len(valid)}, 토큰 중앙값 {lengths[len(lengths) // 2] if lengths else 0}",
    flush=True,
)
if args.dry_run:
    print("--- 첫 예시 ---")
    print(render_prompt(examples[0]["messages"]) + examples[0]["target"] + EOT)
    raise SystemExit

import torch  # noqa: E402
from datasets import Dataset  # noqa: E402
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training  # noqa: E402
from transformers import (  # noqa: E402
    AutoModelForCausalLM,
    BitsAndBytesConfig,
    DataCollatorForSeq2Seq,
    Trainer,
    TrainingArguments,
)

model = AutoModelForCausalLM.from_pretrained(
    args.base,
    device_map="cuda:0",
    dtype=torch.bfloat16,
    quantization_config=BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.bfloat16,
        bnb_4bit_use_double_quant=True,
    ),
)
model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
model = get_peft_model(
    model,
    LoraConfig(
        r=args.rank,
        lora_alpha=args.rank * 2,
        lora_dropout=0.05,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        task_type="CAUSAL_LM",
    ),
)
model.print_trainable_parameters()

trainer = Trainer(
    model=model,
    args=TrainingArguments(
        output_dir=args.out,
        num_train_epochs=args.epochs,
        learning_rate=args.lr,
        per_device_train_batch_size=args.batch,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=args.accum,
        lr_scheduler_type="cosine",
        warmup_steps=0.05,  # transformers 5: 0~1 소수는 전체 스텝 대비 비율
        logging_steps=10,
        eval_strategy="epoch" if valid else "no",
        save_strategy="steps",
        save_steps=args.save_steps,
        save_total_limit=2,
        bf16=True,
        # paged는 VRAM이 모자라면 옵티마이저 상태를 시스템 RAM으로 내보낸다. LoRA 상태는 작아서 필요 없고,
        # 16GB RAM PC에서 체크포인트 저장 중 PC가 멈춘 일이 있었다(2026-12-02)
        optim="adamw_8bit",
        report_to=[],
        seed=args.seed,
    ),
    train_dataset=Dataset.from_list(train),
    eval_dataset=Dataset.from_list(valid) if valid else None,
    data_collator=DataCollatorForSeq2Seq(tokenizer, padding=True, label_pad_token_id=-100),
)
# 저장 도중 멈추면 trainer_state.json이 없거나 optimizer.pt가 0바이트인 체크포인트가 남는다. 다 쓴 것만 쓴다
complete = [
    path
    for path in Path(args.out).glob("checkpoint-*")
    if (path / "trainer_state.json").is_file()
    and (path / "optimizer.pt").is_file()
    and (path / "optimizer.pt").stat().st_size > 0
]
resume = str(max(complete, key=lambda path: int(path.name.split("-")[-1]))) if complete else None
if resume:
    print(f"이어 하기: {resume}", flush=True)
trainer.train(resume_from_checkpoint=resume)
model.save_pretrained(args.out)
tokenizer.save_pretrained(args.out)
print(f"어댑터 저장: {args.out}")
