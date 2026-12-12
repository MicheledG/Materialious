// "Resumed at 2:10": the toast shown when a video opens where the watch history left it.

/** Under this the viewer would not notice the jump, and a toast would only be noise. */
export const RESUME_NOTICE_MIN_SECONDS = 5;

/** The position to announce, or nothing when the start was not a resume from the history. */
export function resumeNoticeTime(startTime: number, fromHistory: boolean): number | undefined {
	if (!fromHistory || !Number.isFinite(startTime)) return undefined;
	return startTime >= RESUME_NOTICE_MIN_SECONDS ? Math.floor(startTime) : undefined;
}
