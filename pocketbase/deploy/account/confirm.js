// Keep email tokens in memory only. Require an explicit click before consuming them.
const link = location.hash.match(/^#\/auth\/(confirm-verification|confirm-password-reset)\/([A-Za-z0-9_.-]+)$/)
if (link) {
  const [, action, token] = link
  history.replaceState(null, "", location.pathname)
  const reset = action === "confirm-password-reset"
  const form = document.querySelector("form")
  const button = form.querySelector("button")
  const statusLine = document.querySelector("p")
  const [password, confirmation] = form.querySelectorAll("input")
  password.disabled = confirmation.disabled = !reset
  form.querySelector("div").hidden = !reset
  document.querySelector("h1").textContent = button.textContent = reset ? "Reset password" : "Verify email"
  statusLine.textContent = reset ? "Choose a new password for your account." : "Confirm your email to enable journal sync."
  form.hidden = false
  form.onsubmit = async event => {
    event.preventDefault()
    if (button.disabled) return
    if (reset && password.value !== confirmation.value) {
      statusLine.textContent = "The passwords must match."
      return
    }
    button.disabled = true
    const data = reset ? { token, password: password.value, passwordConfirm: confirmation.value } : { token }
    try {
      const response = await fetch("/api/collections/users/" + action, {
        method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error",
        credentials: "omit", body: JSON.stringify(data)
      })
      if (!response.ok) {
        statusLine.textContent = reset ? "Check your new password or request a fresh reset link." : "Request a fresh verification link in Bus Logger."
        return
      }
      form.reset()
      form.hidden = true
      statusLine.textContent = reset ? "Password updated. Sign in again in Bus Logger." : "Email verified. Return to Bus Logger to sync."
    } catch {
      statusLine.textContent = "Could not reach Bus Logger. Try again."
    } finally {
      button.disabled = false
    }
  }
}
