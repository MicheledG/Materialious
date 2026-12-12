// The two lists every YouTube account has. Invidious has no such notion, so a personal
// playlist counts as one by its id (YouTube's own, "WL" and "LL") or by its title.

export type ListMatch = (id: string, title: string) => boolean;

export const WATCH_LATER: ListMatch = (id, title) =>
	id === 'WL' || /^(watch later|guarda pi[uù] tardi|da guardare)$/i.test(title.trim());

export const LIKED: ListMatch = (id, title) =>
	id === 'LL' || /^(liked videos?|video piaciuti|mi piace)$/i.test(title.trim());
