import React from "react";

export function BrandMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="8"
        className="fill-brand stroke-brand"
        strokeWidth="1"
      />
      <path
        d="M8 21V16.5M13.5 21V13M19 21V15M24 10.5L18.5 16L13.5 12.5L8 17"
        stroke="#ffffff"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="24" cy="10.5" r="1.75" fill="#ffffff" />
    </svg>
  );
}
