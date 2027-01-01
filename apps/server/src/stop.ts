/** Ends a command. 1 is a mistake in the command. 2 means that the bot gave no answer, or not the one that you expect. */
export class Stop extends Error {
  constructor(
    message: string,
    public code: 1 | 2 = 1,
  ) {
    super(message);
  }
}
