export interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>
  }
  CHALLENGE_SECRET?: string
  CHALLENGE_DIFFICULTY?: string
  CHALLENGE_DISABLED?: string
}
