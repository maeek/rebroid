// Automation file steps reach a managed device through root adbd. Keeping them inside the user's
// shared storage stops them from replacing system files that the platform later runs as root.
export const deviceUserStorageRoots = [
  "/sdcard",
  "/storage/emulated/0",
] as const;

export const deviceUserStoragePathIssue = (
  path: string,
): string | undefined => {
  if (!path.startsWith("/")) return "Path must be absolute.";
  const segments = path.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return "Path must not contain . or .. segments.";
  }
  const normalized = `/${segments.join("/")}`;
  const inside = deviceUserStorageRoots.some(
    (root) => normalized === root || normalized.startsWith(`${root}/`),
  );
  return inside
    ? undefined
    : `Path must be inside ${deviceUserStorageRoots.join(" or ")}.`;
};
