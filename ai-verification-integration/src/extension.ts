/* eslint-disable */
import * as vscode from "vscode";

/* ===============================
   TYPES
=============================== */
type VerificationRecord = {
  question: string;
  accuracy: number;
  risk: string;
  time: string;
};

let userConsent: boolean | undefined = undefined;

/* ===============================
   VALID WORDS (TYPO CHECK)
=============================== */
const VALID_WORDS: string[] = [
  "what", "is", "define", "explain", "used", "for",
  "science", "devops", "java", "python",
  "software", "hardware", "computer",
  "pollution", "environment", "climate",
  "algorithm", "data", "system", "process",
  "application", "development"
];

/* ===============================
   ACTIVATE
=============================== */
export function activate(context: vscode.ExtensionContext) {
  console.log("AI Verification Extension Activated");

  /* ===============================
     VERIFY COMMAND
  =============================== */
  const verifyDisposable = vscode.commands.registerCommand(
    "ai-verification.verifyAnswer",
    async () => {
      console.log("=== VERIFY COMMAND TRIGGERED ===");

      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage("No active editor found");
        return;
      }

      /* Consent */
      if (userConsent === undefined) {
        const choice = await vscode.window.showInformationMessage(
          "Allow AI answer verification?",
          { modal: true },
          "Yes",
          "No"
        );
        userConsent = choice === "Yes";
        console.log("User consent:", userConsent);
      }
      if (!userConsent) return;

      /* Ask question */
      let question = await vscode.window.showInputBox({
        prompt: "Enter the question you asked the AI"
      });
      if (!question) return;

      console.log("Original question:", question);

      /* Typo correction */
      const corrected = getExactCorrection(question);
      if (corrected) {
        console.log("Suggested correction:", corrected);

        const choice = await vscode.window.showInformationMessage(
          `Did you mean:\n"${corrected}"`,
          "Yes",
          "Edit",
          "Cancel"
        );

        if (choice === "Yes") {
          question = corrected;
        } else if (choice === "Edit") {
          const edited = await vscode.window.showInputBox({
            value: corrected
          });
          if (!edited) return;
          question = edited;
        } else {
          return;
        }
      }

      console.log("Final question used:", question);

      /* Read AI answer */
      const aiAnswer = editor.document.getText().trim();
      console.log("AI answer length:", aiAnswer.length);

      if (!aiAnswer || aiAnswer.length < 20) {
        vscode.window.showErrorMessage("No AI answer detected yet");
        return;
      }

      /* Payload */
      const payload = {
        question,
        ai_answer: aiAnswer,
        source: "vscode-editor",
        timestamp: new Date().toISOString()
      };

      console.log("Sending payload to backend:", {
        question,
        ai_answer_preview: aiAnswer.substring(0, 60) + "..."
      });

      /* Backend call */
      try {
        const response = await fetch("http://127.0.0.1:8000/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        const result = await response.json() as {
          accuracy: number;
          supported_claims: number;
          unsupported_claims: number;
        };

        console.log("Backend response:", result);

        /* Risk + Reasons */
        const riskLabel = getRiskLabel(result.accuracy);
        const reasons = getConfidenceReasons(
          result.accuracy,
          result.unsupported_claims
        );

        console.log("Risk label:", riskLabel);
        console.log("Reasons:", reasons);

        /* Save history */
        saveHistory(context, {
          question,
          accuracy: result.accuracy,
          risk: riskLabel,
          time: new Date().toLocaleTimeString()
        });

        /* Show popup */
        vscode.window.showInformationMessage(
          `Verification Complete ✅\n\n` +
          `Accuracy: ${(result.accuracy * 100).toFixed(0)}%\n` +
          `Risk Level: ${riskLabel}\n\n` +
          `Why this result?\n${reasons.join("\n")}`
        );

      } catch (err) {
        console.error("Backend error:", err);
        vscode.window.showErrorMessage("Backend not reachable");
      }
    }
  );

  /* ===============================
     HISTORY COMMAND
  =============================== */
  const historyDisposable = vscode.commands.registerCommand(
    "ai-verification.showHistory",
    async () => {
      console.log("History command triggered");

      const history =
        context.globalState.get<VerificationRecord[]>("verificationHistory") || [];

      if (history.length === 0) {
        vscode.window.showInformationMessage("No verification history yet.");
        return;
      }

      const items = history.map((h, i) => ({
        label: `${i + 1}) ${h.question}`,
        description: `Accuracy: ${(h.accuracy * 100).toFixed(0)}% | ${h.risk}`,
        detail: `Verified at ${h.time}`
      }));

      vscode.window.showQuickPick(items, {
        title: "Verification History (Last 5)"
      });
    }
  );

  context.subscriptions.push(verifyDisposable, historyDisposable);
}

export function deactivate() {}

/* ===============================
   SAVE HISTORY
=============================== */
function saveHistory(
  context: vscode.ExtensionContext,
  record: VerificationRecord
) {
  const history =
    context.globalState.get<VerificationRecord[]>("verificationHistory") || [];

  history.unshift(record);
  if (history.length > 5) history.pop();

  context.globalState.update("verificationHistory", history);
}

/* ===============================
   RISK LABEL LOGIC
=============================== */
function getRiskLabel(accuracy: number): string {
  if (accuracy < 0.41) return "🔴 High Hallucination Risk";
  if (accuracy < 0.71) return "🟡 Needs Verification";
  return "🟢 Safe";
}

/* ===============================
   CONFIDENCE REASONS
=============================== */
function getConfidenceReasons(
  accuracy: number,
  unsupportedClaims: number
): string[] {
  const reasons: string[] = [];

  if (unsupportedClaims > 0) {
    reasons.push("• Some claims could not be verified");
  }
  if (accuracy < 1) {
    reasons.push("• Answer may include extra or uncertain information");
  }
  if (reasons.length === 0) {
    reasons.push("• All claims appear to be supported");
  }

  return reasons;
}

/* ===============================
   TYPO CORRECTION
=============================== */
function getExactCorrection(input: string): string | null {
  const words = input.split(/\s+/);
  let corrected = [...words];
  let changed = false;

  words.forEach((word, i) => {
    const clean = word.toLowerCase().replace(/[^a-z]/g, "");
    if (!clean || VALID_WORDS.includes(clean)) return;

    let best = "";
    let bestDist = Infinity;

    for (const v of VALID_WORDS) {
      const d = levenshtein(clean, v);
      if (d <= 2 && d < bestDist) {
        bestDist = d;
        best = v;
      }
    }

    if (best) {
      changed = true;
      corrected[i] = word.replace(new RegExp(clean, "i"), best);
    }
  });

  if (!changed) return null;

  let result = corrected.join(" ");
  result = result.charAt(0).toUpperCase() + result.slice(1);
  if (!result.endsWith("?")) result += "?";

  return result;
}

/* ===============================
   LEVENSHTEIN DISTANCE
=============================== */
function levenshtein(a: string, b: string): number {
  const matrix: number[][] = [];

  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      matrix[i][j] =
        b[i - 1] === a[j - 1]
          ? matrix[i - 1][j - 1]
          : Math.min(
              matrix[i - 1][j - 1] + 1,
              matrix[i][j - 1] + 1,
              matrix[i - 1][j] + 1
            );
    }
  }
  return matrix[b.length][a.length];
}
