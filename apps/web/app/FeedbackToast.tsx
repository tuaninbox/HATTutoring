"use client";

import { useEffect, useState } from "react";

export function FeedbackToast({ message, kind = "success", onDismiss }: {
  message: string;
  kind?: "success" | "error";
  onDismiss?: () => void;
}) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    setVisible(true);
    const timeout = window.setTimeout(() => setVisible(false), 5000);
    return () => window.clearTimeout(timeout);
  }, [message]);
  if (!message || !visible) return null;
  return <div className={`feedback feedback-${kind}`} role={kind === "error" ? "alert" : "status"}>
    <span className="feedback-icon" aria-hidden="true">{kind === "error" ? "!" : "✓"}</span>
    <div className="feedback-content">
      <strong>{kind === "error" ? "Action needed" : "Success"}</strong>
      <span>{message}</span>
    </div>
    <button type="button" className="feedback-dismiss" aria-label="Dismiss notification" onClick={() => { setVisible(false); onDismiss?.(); }}>×</button>
  </div>;
}
