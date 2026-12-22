/** Thrown by adapters. `permanent` means the provider rejected the recipient for good (hard bounce). */
export class SendError extends Error {
  constructor(
    message: string,
    readonly permanent = false,
  ) {
    super(message);
    this.name = "SendError";
  }
}
