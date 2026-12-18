export function validateSignupInput(input: { name?: unknown; email?: unknown; password?: unknown; role?: unknown }) {
  const name = String(input.name || "").trim();
  const email = String(input.email || "").trim().toLowerCase();
  const password = String(input.password || "");
  if (!name || name.length > 100) return "Name cannot be blank.";
  if (password.length < 12 || password.length > 128) return "Password must be at least 12 characters.";
  if (input.role !== "customer" && input.role !== "provider") return "Role must be 'customer' or 'provider'.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "Enter a valid email address.";
  return null;
}
