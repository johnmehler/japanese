import { notifyStoreChanged, srsPrefixToStoreKey } from './cloudSync';
import { readLocalJson, writeLocalJson } from './utils';

export type CardState = {
	id: string;
	easeFactor: number;
	interval: number;
	repetitions: number;
	dueDate: number;
};

const DAY_MS = 86_400_000;

export function updateCard(state: CardState, quality: number): CardState {
	let { easeFactor, interval, repetitions } = state;
	const now = Date.now();
	if (quality < 3) {
		repetitions = 0;
		interval = 0;
	} else {
		interval = repetitions === 0 ? 1 : repetitions === 1 ? 6 : Math.max(1, Math.round(interval * easeFactor));
		repetitions += 1;
	}
	easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
	return { ...state, easeFactor, interval, repetitions, dueDate: quality < 3 ? now : now + interval * DAY_MS };
}

export class SRSDeck {
	private prefix: string;
	private states: Record<string, CardState>;

	constructor(prefix: string) {
		this.prefix = prefix;
		this.states = readLocalJson<Record<string, CardState>>(`srs:${prefix}`) ?? {};
	}

	reload(): void {
		this.states = readLocalJson<Record<string, CardState>>(`srs:${this.prefix}`) ?? {};
	}

	getState(id: string): CardState {
		return this.states[id] ?? { id, easeFactor: 2.5, interval: 0, repetitions: 0, dueDate: Date.now() };
	}

	hasReviewed(id: string): boolean {
		return Boolean(this.states[id]);
	}

	isDue(id: string): boolean {
		return Date.now() >= this.getState(id).dueDate;
	}

	getDueCards(ids: string[]): string[] {
		const due = ids.filter((id) => this.isDue(id));
		return due.length > 0 ? due : ids;
	}

	review(id: string, quality: number): CardState {
		const updated = updateCard(this.getState(id), quality);
		this.states[id] = updated;
		writeLocalJson(`srs:${this.prefix}`, this.states);
		notifyStoreChanged(srsPrefixToStoreKey(this.prefix), this.states);
		return updated;
	}

	reset() {
		this.states = {};
		writeLocalJson(`srs:${this.prefix}`, this.states);
		notifyStoreChanged(srsPrefixToStoreKey(this.prefix), this.states);
	}
}
