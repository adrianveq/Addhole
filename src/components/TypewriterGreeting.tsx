import React, { useEffect, useState } from "react";

interface TypewriterGreetingProps {
  accentColor?: string;
  lang?: string;
}

/**
 * Typewriter animation for the welcome screen:
 * types "Hello, as", backspaces "as", then types "Addhole" -> "Hello, Addhole".
 */
export const TypewriterGreeting: React.FC<TypewriterGreetingProps> = ({
  accentColor = "#38BDF8",
  lang = "en",
}) => {
  const [text, setText] = useState("");
  const [cursorVisible, setCursorVisible] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const timeouts: number[] = [];

    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(() => {
          if (!cancelled) resolve();
        }, ms);
        timeouts.push(id);
      });

    const run = async () => {
      const isPl = lang === "pl";
      const initial = isPl ? "Cho" : "Hello, as";
      const prefix = isPl ? "" : "Hello, ";
      const suffixChars = [...(isPl ? "*holernie praktyczny!" : "Addhole!")];

      await wait(250);
      for (let i = 1; i <= initial.length; i++) {
        if (cancelled) return;
        setText(initial.slice(0, i));
        await wait(75);
      }

      await wait(550);

      for (let i = initial.length - 1; i >= prefix.length; i--) {
        if (cancelled) return;
        setText(initial.slice(0, i));
        await wait(95);
      }

      await wait(200);

      for (let i = 1; i <= suffixChars.length; i++) {
        if (cancelled) return;
        setText(prefix + suffixChars.slice(0, i).join(""));
        await wait(125);
      }
    };

    run();

    const blinkId = window.setInterval(() => {
      setCursorVisible((v) => !v);
    }, 530);

    return () => {
      cancelled = true;
      timeouts.forEach((id) => window.clearTimeout(id));
      window.clearInterval(blinkId);
    };
  }, [lang]);

  return (
    <div
      style={{
        fontSize: 20,
        fontWeight: 400,
        fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
        color: "#94A3B8",
        letterSpacing: "0.02em",
        minHeight: 26,
        marginBottom: "clamp(10px, 1.4vw, 14px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <span>
        {lang === "pl" && text.startsWith("*") ? (
          <>
            <span style={{ color: accentColor }}>*</span>
            {text.slice(1)}
          </>
        ) : (
          text
        )}
      </span>
      <span
        aria-hidden="true"
        style={{
          display: "inline-block",
          width: 2,
          height: 20,
          marginLeft: 2,
          backgroundColor: accentColor,
          opacity: cursorVisible ? 1 : 0,
          transition: "opacity 0.1s ease",
        }}
      />
    </div>
  );
};
