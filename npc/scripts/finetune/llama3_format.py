"""학습(train.py)과 시험 서버(hf-serve.py --llama3)가 함께 쓰는 프롬프트 형식 (D-019).

cookieshake Q4 Ollama 템플릿과 같은 Llama 3 형식이다. Kanana 공식 Jinja 템플릿은
system 앞에 빈 system 블록을 하나 더 붙이므로(MODEL_EVAL D-018-B) 쓰지 않는다.
"""

HEADER = "<|start_header_id|>{role}<|end_header_id|>\n\n"
EOT = "<|eot_id|>"


def render_prompt(messages: list[dict]) -> str:
    """메시지 배열을 assistant 차례 직전까지의 프롬프트로 만든다 (도구 없음)"""
    text = "<|begin_of_text|>"
    for message in messages:
        text += HEADER.format(role=message["role"]) + message["content"] + EOT
    return text + HEADER.format(role="assistant")
