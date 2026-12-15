/// <reference types="vite/client" />
const guide = import.meta.env.BASE_URL + "design-system";
if (location.pathname.replace(/\/$/, "") === guide) {
  await import("./main.tsx");
} else {
  await import("./workspace.tsx");
}
