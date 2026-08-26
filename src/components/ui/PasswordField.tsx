"use client";

import { useState } from "react";
import { inputStyle } from "@/lib/ui";

export function PasswordField({
  value,
  onChange,
  placeholder,
  id,
  name,
  autoComplete,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  id?: string;
  name?: string;
  autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  const aria = show ? "Hide password" : "Show password";
  return (
    <div style={{ position: "relative" }}>
      <input
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        type={show ? "text" : "password"}
        placeholder={placeholder}
        autoComplete={autoComplete}
        style={{ ...inputStyle, padding: "12px 44px 12px 14px", marginBottom: 0 }}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        title={aria}
        aria-label={aria}
        style={{
          position: "absolute",
          right: 8,
          top: "50%",
          transform: "translateY(-50%)",
          background: "transparent",
          border: "none",
          cursor: "pointer",
          fontSize: 16,
          padding: 6,
          lineHeight: 1,
        }}
      >
        {show ? "🙈" : "👁"}
      </button>
    </div>
  );
}
