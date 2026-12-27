// Words that somebody else may have written, on their way to a screen, to a model or into a sentence of ours.

/** What turns the text around, hides in it or moves the cursor. The joiners stay, which Persian, Hindi and many signs need, and so does what picks a sign's form. */
const CONTROL = /[\p{Cc}\u2028\u2029]+/gu
const UNSEEN = /(?![\u200C\u200D\uFE00-\uFE0F])\p{Default_Ignorable_Code_Point}/gu
const UNSEEN_OR_CONTROL = /(?![\n\t\u200C\u200D\uFE00-\uFE0F])[\p{Cc}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu

/** One line, with nothing in it that can't be seen. */
export const oneLine = (s: string) => s.replace(UNSEEN, "").replace(CONTROL, " ").replace(/\s+/g, " ").trim()
/** The same for a text of several lines. */
export const legible = (s: string) => s.replace(/\r\n?/g, "\n").replace(UNSEEN_OR_CONTROL, "")
/** Nothing in it can look like a tag that means something to whoever reads it, or end the one it stands in. */
export const tame = (s: string) => s.replaceAll("<", "‹")
/** For what the agent may want to send back word by word: only our own mark is taken apart. */
export const unmarked = (s: string) => s.replace(/<(?=[^\p{L}<]{0,8}jidai-code)/giu, "‹")
/** Somebody's words between quotation marks of ours, which they can't close. */
export const quoted = (s: string) => s.replace(/["“”„«»]/g, "'")
