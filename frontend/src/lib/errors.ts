import axios from "axios";

export function errorMessage(error: unknown) {
  const response = axios.isAxiosError(error) ? error.response : undefined;
  switch (response?.status) {
    case 401: return "Sign-in failed. Check your email and password or sign in again.";
    case 403: return "Your account does not have permission for this action.";
    case 404: return "The requested resource is unavailable.";
    case 409:
      return response.data?.code === "membership_exists" ? "This user is already a member."
        : response.data?.code === "registration_conflict" ? "Registration could not be completed with this email."
        : "This change conflicts with the current account or project.";
    case 422: return "Check the fields and try again.";
    case 429: {
      const seconds = Number(response.headers?.["retry-after"]);
      return Number.isInteger(seconds) && seconds > 0
        ? "Too many attempts. Try again in " + seconds + " seconds."
        : "Too many attempts. Wait before trying again.";
    }
    default: return "The request could not be completed. Check your connection and try again.";
  }
}
