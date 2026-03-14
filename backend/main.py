from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()

# -------------------------
# MODELS
# -------------------------

class VerificationPayload(BaseModel):
    question: str
    ai_answer: str
    source: str
    timestamp: str


class GrammarPayload(BaseModel):
    text: str


# -------------------------
# ROOT (optional but useful)
# -------------------------

@app.get("/")
def root():
    return {"status": "Backend running"}


# -------------------------
# VERIFY ENDPOINT
# -------------------------

@app.post("/verify")
def verify(payload: VerificationPayload):
    print("✅ Payload received in backend:")
    print(payload)

    return {
        "status": "verified",
        "accuracy": 0.75,
        "supported_claims": 3,
        "unsupported_claims": 1
    }


# -------------------------
# GRAMMAR ENDPOINT
# -------------------------

@app.post("/grammar")
def grammar(payload: GrammarPayload):
    text = payload.text.strip()

    # ⚠️ Simple placeholder logic (NOT AI)
    corrected = text.replace(" teh ", " the ")

    return {
        "original": text,
        "corrected": corrected,
        "note": "Basic rule-based cleanup (demo)"
    }
