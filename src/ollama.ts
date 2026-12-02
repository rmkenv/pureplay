const headers: Record<string, string> = {
  "content-type": "application/json",
};

if (process.env.OLLAMA_API_KEY) {
  headers.Authorization = `Bearer ${process.env.OLLAMA_API_KEY}`;
}

const response = await fetch(`${base}/api/generate`, {
  method: "POST",
  headers,
  body: JSON.stringify({
    model: process.env.OLLAMA_MODEL || "qwen2.5:14b",
    prompt,
    stream: false,
  }),
});
