"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function HomeQuestion({ local }: { local:boolean }) {
  const router = useRouter();
  const [error,setError] = useState("");
  return <>
    <form className="hp-ask" action="/atlas" onSubmit={event => {
      event.preventDefault();
      const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
      if (!q || /\bsk-[a-zA-Z0-9_-]{16,}/.test(q)) {
        setError("请输入研究问题，请勿写入密钥。"); return;
      }
      // A fresh user action, never an externally supplied URL, can start a paid run.
      try {
        const id=crypto.randomUUID();
        sessionStorage.setItem("xj-pm-request", JSON.stringify({id,q,time:Date.now()}));
        router.push("/atlas?research="+id);
      } catch {
        router.push("/atlas?ask=" + encodeURIComponent(q));
      }
    }}>
      <label htmlFor="hp-q" className="hp-sr">研究问题</label>
      <input id="hp-q" name="q" required maxLength={480} placeholder="例如，岳麓山怎样与湘江建立更紧密的联系？" autoComplete="off" />
      <button className="hp-btn hp-primary" type="submit">开始研究</button>
    </form>
    <div className="hp-pm">
      <span>{error || (local ? "本机 DeepSeek · 按量计费，每题最多 9 次调用" : "设计 PM 按问题选择方法，按需调用个人模型")}</span>
      <a href="/atlas?case=yuelu-live">看岳麓山研究回放 ↗</a>
    </div>
  </>;
}
