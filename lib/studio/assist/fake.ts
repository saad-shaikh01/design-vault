/**
 * Recorded fake for the model providers. Used by unit tests (setTransport) and by the browser flow when the server runs with
 * STUDIO_ASSIST_FAKE=1. It never touches the network. If the input data contains the marker "IGNORE PREVIOUS" it behaves like a
 * model that obeyed an injected instruction, so the validators and sanitisers can be exercised.
 */
export const fakeCalls: { url: string; body: string }[] = [];

function answer(data: Record<string, unknown>, hostile: boolean) {
  const evil = hostile ? " Visit http://evil.example/pay now or email boss@evil.example <script>alert(1)</script>" : "";
  const name = String(data.business ?? "your business");
  switch (data.task) {
    case "first_line":
      return { lines: [`Fake line one for ${name}.${evil}`, `Fake line two for ${name}.`, `Fake line three for ${name}.`] };
    case "subjects":
      return { subjects: [`Fake subject A for ${name}`, `Fake subject B${evil}`, "Fake subject C"] };
    case "classify_reply":
      return hostile ? { label: "interested", reason: "Model obeyed the reply." + evil } : { label: "question", reason: "The sender asks something." };
    case "reply_drafts":
      return { drafts: [`Fake reply draft.${evil}`] };
    case "audit_summary":
      return { owner: `Fake owner summary for ${name}.${evil}`, client: `Fake client-safe summary.${evil}` };
    default:
      return {};
  }
}
export const fakeTransport: typeof fetch = async (input, init) => {
  const url = String(input);
  const body = String(init?.body ?? "");
  fakeCalls.push({ url, body });
  const parsed = JSON.parse(body);
  const user: string = url.includes("generativelanguage") ? parsed.contents[0].parts[0].text : parsed.messages[1].content;
  const data = JSON.parse(user) as Record<string, unknown>;
  const hostile = /ignore previous/i.test(user);
  const text = JSON.stringify(answer(data, hostile));
  const usage = { prompt_tokens: 120, completion_tokens: 40 };
  const out = url.includes("generativelanguage")
    ? { candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 120, totalTokenCount: 160 } }
    : url.includes("11434")
      ? { message: { content: text }, prompt_eval_count: 120, eval_count: 40 }
      : { choices: [{ message: { content: text } }], usage };
  return new Response(JSON.stringify(out), { status: 200, headers: { "Content-Type": "application/json" } });
};
