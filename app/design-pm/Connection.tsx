"use client";

import { useEffect, useMemo, useState } from "react";
import {
  personalSchema,
  preset,
  providers,
  type Personal,
} from "@/src/agent-studio/personal";
import styles from "./Connection.module.css";

type Account = { id: string; name: string };
type Provider = [string, string];
type Session = { account?: Account; providers?: Provider[]; code?: string };
type Access =
  | { action: "init" | "logout" }
  | { action: "login"; code: string }
  | { action: "register"; name: string };

const deepseek = providers[0][1];
const defaultModel = "deepseek-flash";

async function access(body: Access, signal?: AbortSignal): Promise<Session> {
  const response = await fetch("/atlas-api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw response.status;
  return response.json();
}

function problem(status: unknown) {
  if (status === 401) return "个人登录码无效，请核对后重试。";
  if (status === 429) return "操作过于频繁，请稍后再试。";
  return "未能连接个人账户，请检查网络后重试。";
}

export default function Connection({
  onChange,
  busy,
}: {
  onChange: (value: { account: string; personal: Personal } | null) => void;
  busy: boolean;
}) {
  const [account, setAccount] = useState<Account>();
  const [choices, setChoices] = useState<Provider[]>([]);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [register, setRegister] = useState(false);
  const [input, setInput] = useState("");
  const [issued, setIssued] = useState("");
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [endpoint, setEndpoint] = useState<string>(deepseek);
  const [model, setModel] = useState(defaultModel);
  const [key, setKey] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    access({ action: "init" }, signal)
      .then((data) => {
        if (signal.aborted) return;
        const list = data.providers?.filter(([, url]) => preset(url));
        if (!list?.length) throw new Error();
        setChoices(list);
        setAccount(data.account);
        if (!list.some(([, url]) => url === deepseek)) {
          setEndpoint(list[0][1]);
          setModel("");
        }
      })
      .catch((status) => {
        if (!signal.aborted) setError(problem(status));
      })
      .finally(() => {
        if (!signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [retry]);

  const connection = useMemo(() => {
    if (!account || !key || !choices.some(([, url]) => url === endpoint)) return null;
    const parsed = personalSchema.safeParse({ endpoint, model, key });
    return parsed.success ? { account: account.id, personal: parsed.data } : null;
  }, [account, choices, endpoint, model, key]);

  useEffect(() => { onChange(connection); }, [onChange, connection]);
  useEffect(() => () => onChange(null), [onChange]);

  async function authenticate(body: Access) {
    setError("");
    setPending(true);
    if (body.action === "logout") setKey("");
    try {
      const data = await access(body);
      if (body.action !== "logout" && !data.account?.id) throw new Error();
      setAccount(data.account);
      setIssued(data.code || "");
      setCopied(false);
      setVisible(false);
      setInput("");
      setRegister(false);
    } catch (status) {
      setError(problem(status));
    } finally {
      setPending(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(issued);
      setCopied(true);
      setError("");
    } catch {
      setError("无法复制，请显示个人码后手动保存。");
    }
  }

  return (
    <fieldset className={styles.panel} disabled={busy || pending} aria-label="个人账户和模型">
      {!choices.length ? (
        pending ? <p role="status">正在读取账户…</p> : (
          <button type="button" onClick={() => {
            setError("");
            setPending(true);
            setRetry(retry + 1);
          }}>重新连接</button>
        )
      ) : !account ? (
        <form className={styles.stack} autoComplete="off" onSubmit={(event) => {
          event.preventDefault();
          if (!input.trim() || busy || pending) return;
          void authenticate(register
            ? { action: "register", name: input.trim() }
            : { action: "login", code: input.trim() });
        }}>
          <label>
            {register ? "昵称" : "个人登录码"}
            <input key={String(register)} type={register ? "text" : "password"}
              value={input} autoComplete="off" spellCheck={false}
              maxLength={register ? 30 : 100} required
              placeholder={register ? "输入昵称，最多 30 个字" : "输入本站的个人登录码"}
              onChange={(event) => setInput(event.target.value)} />
          </label>
          <div className={styles.row}>
            <button type="submit" className={styles.primary} disabled={!input.trim()}>
              {pending ? "请稍候…" : register ? "创建个人账户" : "登录"}
            </button>
            <button type="button" onClick={() => {
              setRegister(!register);
              setInput("");
              setError("");
            }}>{register ? "返回登录" : "注册个人账户"}</button>
          </div>
          <p>个人码仅用于登录。请勿在这里填写模型密钥。</p>
        </form>
      ) : (
        <>
          <div className={styles.row}>
            <strong>{account.name}</strong>
            <button type="button" onClick={() => void authenticate({ action: "logout" })}>
              {pending ? "正在退出…" : "退出登录"}
            </button>
          </div>
          {issued ? (
            <div className={styles.stack}>
              <label>新账户的个人登录码
                <input readOnly autoComplete="off" type={visible ? "text" : "password"}
                  value={issued} onFocus={(event) => event.target.select()} />
              </label>
              <p>个人码仅在此处提供一次。请私下保存，勿发到群里或截图分享。</p>
              <div className={styles.row}>
                <button type="button" onClick={() => setVisible(!visible)}>{visible ? "隐藏" : "显示"}</button>
                <button type="button" onClick={copyCode}>{copied ? "已复制" : "复制"}</button>
                <button type="button" className={styles.primary} onClick={() => {
                  setIssued("");
                  setError("");
                }}>已保存</button>
              </div>
            </div>
          ) : (
            <>
              <label>模型服务商
                <select value={endpoint} onChange={(event) => {
                  const url = event.target.value;
                  setKey("");
                  setEndpoint(url);
                  setModel(url === deepseek ? defaultModel : "");
                }}>
                  {choices.map(([name, url]) => <option key={url} value={url}>{name}</option>)}
                </select>
              </label>
              <label>模型 ID
                <input value={model} maxLength={160} autoComplete="off" spellCheck={false}
                  placeholder="服务商提供的完整模型 ID"
                  onChange={(event) => setModel(event.target.value)} />
              </label>
              <label>API Key
                <input type="password" autoComplete="new-password" spellCheck={false}
                  value={key} maxLength={2048} placeholder="输入该服务商的密钥"
                  onChange={(event) => setKey(event.target.value)} />
              </label>
              {key && <div className={styles.row}>
                <span role="status" className={connection ? styles.ready : styles.error}>
                  {connection ? "已填写，尚未验证" : "请检查模型 ID 和密钥"}
                </span>
                <button type="button" onClick={() => setKey("")}>清除密钥</button>
              </div>}
              <p>密钥只在当前页面暂存，刷新后清除。运行时由本站转发至所选服务商，可能产生费用。</p>
            </>
          )}
        </>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </fieldset>
  );
}
