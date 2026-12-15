export {};
if (location.pathname.replace(/\/$/, "") === "/design-system") {
  await import("./main.tsx");
} else {
  await import("./workspace.tsx");
}
