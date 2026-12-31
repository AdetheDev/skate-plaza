import type { PersonId } from './people';
import type { BoardId, WorldId } from './roster';

/** Who can speak. 'you' is whichever rider was chosen. */
export type Speaker = 'you' | 'remi' | NpcId;
export type NpcId = 'femi' | 'halima' | 'bode' | 'ngozi' | 'alhaji' | 'june' | 'theo' | 'ray' | 'walt' | 'gus' | 'sal' | 'remi';
export interface Line { who: Speaker; text: string }
export interface Npc { id: NpcId; name: string; role: string; person: PersonId; world: WorldId; x: number; z: number; /** Heading; 0 faces -Z. */ yaw: number; idle: 'idle' | 'breathe' | 'look' | 'phone' | 'idleF'; talk: 'talkA' | 'talkB' | 'talkC' | 'talkF'; chat: string[]; hidden?: boolean }

type XZ = [number, number];
export type Step =
  | { do: 'go'; at: XZ; r: number; text: string }
  | { do: 'trick'; want: 'ollie' | 'flip' | 'any'; at?: XZ; r?: number; count?: number; text: string }
  | { do: 'grind'; on?: 'handrail' | 'ledge'; at?: XZ; r?: number; text: string }
  | { do: 'combo'; points: number; at?: XZ; r?: number; text: string }
  | { do: 'route'; gates: XZ[]; seconds: number; text: string }
  | { do: 'collect'; at: XZ[]; text: string }
  | { do: 'talk'; to: NpcId; lines: Line[]; text: string };
export interface Mission { id: string; world: WorldId; title: string; giver: NpcId; night?: boolean; brief: Line[]; steps: Step[]; outro: Line[]; board?: BoardId; tape?: string }

export const NPCS: Npc[] = [
  { id: 'femi', name: 'Femi', role: 'Board shop owner', person: 'femi', world: 'lagos', x: -24.6, z: 41.9, yaw: 0, idle: 'idle', talk: 'talkC', chat: ['Bearings, bushings, advice. The advice is free.', 'If it squeaks, bring it. If it breaks, bring money.'] },
  { id: 'halima', name: 'Mama Halima', role: 'Runs the food stall', person: 'halima', world: 'lagos', x: 20.2, z: 23.2, yaw: 0, idle: 'idleF', talk: 'talkF', chat: ['Eat before you fall down. Then eat after.', 'My customers do not like wheels near the pepper.'] },
  { id: 'bode', name: 'Bode', role: 'Bridge foreman', person: 'bode', world: 'lagos', x: 27.9, z: -10.6, yaw: 1.5, idle: 'look', talk: 'talkA', chat: ['This bridge has held forty years. It will hold you.', 'Hard hat area. For me. You people have hard heads already.'] },
  { id: 'ngozi', name: 'Ngozi', role: 'Works at the civic office', person: 'ngozi', world: 'lagos', x: -31.8, z: 47.2, yaw: 1.2, idle: 'phone', talk: 'talkF', chat: ['I have a meeting. I always have a meeting.', 'They want to put a fence round the steps. I keep losing the form.'] },
  { id: 'alhaji', name: 'Alhaji Musa', role: 'Sits by the lagoon', person: 'alhaji', world: 'lagos', x: -6.4, z: 64.4, yaw: 0.3, idle: 'breathe', talk: 'talkB', chat: ['The water is quiet tonight. That is when to listen.', 'I have watched four generations fall off that ledge.'] },
  { id: 'june', name: 'June', role: 'Photographer', person: 'june', world: 'newyork', x: 11.9, z: 38.9, yaw: 1.2, idle: 'idleF', talk: 'talkF', chat: ['Good light. Ten more minutes of it, maybe.', 'I shoot film because it makes people wait.'] },
  { id: 'theo', name: 'Theo', role: 'Delivers pizza', person: 'theo', world: 'newyork', x: -8.6, z: 9.4, yaw: -1.2, idle: 'look', talk: 'talkC', chat: ['Sixth floor walk-up, no tip. That’s my whole life story.', 'You’re faster than the bike. Don’t tell the bike.'] },
  { id: 'ray', name: 'Ray', role: 'Bridge crew', person: 'ray', world: 'newyork', x: 27.4, z: -53.2, yaw: 0.2, idle: 'idle', talk: 'talkA', chat: ['Paint one end, by the time you’re done the other end’s rusted.', 'Park’s open. Mind the wet concrete. There’s always wet concrete.'] },
  { id: 'walt', name: 'Walt', role: 'Courthouse guard', person: 'walt', world: 'newyork', x: 19.8, z: -15.2, yaw: 1.9, idle: 'breathe', talk: 'talkB', chat: ['I didn’t see anything. I’m very good at it.', 'Twenty-two years on these steps. My knees know every one.'] },
  { id: 'gus', name: 'Gus', role: 'Tailor', person: 'gus', world: 'newyork', x: 13.2, z: 7.3, yaw: 2.6, idle: 'idle', talk: 'talkC', chat: ['Those trousers. Who did this to you?', 'A good hem outlives the man.'] },
  { id: 'remi', name: 'Remi', role: 'Filmmaker', person: 'dot', world: 'newyork', x: 15.8, z: -26.2, yaw: -1.6, idle: 'idleF', talk: 'talkF', chat: ['One more? The light’s still good.', 'I’ve got nine minutes of tape left. Make it worth it.'], hidden: true },
];

const L = (who: Speaker, text: string): Line => ({ who, text });
export const MISSIONS: Mission[] = [
  /* ---------------------------------- Lagos ---------------------------------- */
  { id: 'lagos-1', world: 'lagos', title: 'The box under the counter', giver: 'femi',
    brief: [L('femi', 'You’re the one asking about Remi.'), L('you', 'Did you know her?'), L('femi', 'I built her boards. She came here to film the best line in Lagos, shot half of it, and went. No goodbye.'), L('femi', 'She left a box with me. “Give it to someone who’d understand it.” So. Show me you can stand on that thing.')],
    steps: [{ do: 'trick', want: 'ollie', count: 2, text: 'Land two ollies' }, { do: 'trick', want: 'flip', text: 'Land a flip or a shuvit' }, { do: 'grind', on: 'ledge', at: [21.8, -4], r: 9, text: 'Grind the yellow ledge under the bridge' }, { do: 'go', at: [-23.4, 41], r: 3, text: 'Go back to Femi' }],
    outro: [L('femi', 'All right. You’ve got feet.'), L('femi', 'It’s a camera and one tape. The label says “one of six”. I never watched it.'), L('you', 'Where are the others?'), L('femi', 'She ate at Mama Halima’s every day. Start there, and go hungry.')], tape: 'Tape one: Femi’s counter' },
  { id: 'lagos-2', world: 'lagos', title: 'Hot soup', giver: 'halima',
    brief: [L('halima', 'You want to talk about my Remi? I am busy. My boy has not come and the soup is getting cold.'), L('you', 'I could take it.'), L('halima', 'On that? Hm.'), L('halima', 'Three plates. The office, the lagoon, the men on the bridge. If one drop is on the lid, we have nothing to discuss.')],
    steps: [{ do: 'route', gates: [[2, 20], [-13, 10], [-30, 14], [-31, 57], [-14, 63.5], [8, 63.5], [6, 40], [10, 16], [27, -8]], seconds: 95, text: 'Deliver the food while it’s hot' }, { do: 'go', at: [20.2, 21.2], r: 2.6, text: 'Return to Mama Halima' }],
    outro: [L('halima', 'Not one drop.'), L('halima', 'She used to carry plates for me too. She said the road was the only honest editor.'), L('halima', 'This was behind the salt. Two of six. She filmed my hands for an hour. Who films hands?')], tape: 'Tape two: the stall' },
  { id: 'lagos-3', world: 'lagos', title: 'Bode’s numbers', giver: 'bode',
    brief: [L('bode', 'Stop there. You see these ramps? Not on any drawing. I have to report them.'), L('you', 'Who poured them?'), L('bode', 'Who do you think? Your filmmaker, my cement, and four Sundays.'), L('bode', 'My survey tags blew off the columns this morning. No tags, no survey. No survey, no report. But then I am out of a job. Find them, and I’ll write something… vague.')],
    steps: [{ do: 'collect', at: [[13, -36], [28.4, -24], [20, -17], [11.4, 6.5], [24, 13.2], [31.2, -2]], text: 'Collect the survey tags' }, { do: 'combo', points: 600, at: [20, -14], r: 36, text: 'Test the ramps: score 600 in one combo' }],
    outro: [L('bode', '“Decorative drainage features.” That’s what I’m calling them.'), L('bode', 'Here. She paid me back for the cement with this. I have a son who skates now, thanks to her.')], tape: 'Tape three: four Sundays' },
  { id: 'lagos-4', world: 'lagos', title: 'Before the fence', giver: 'ngozi',
    brief: [L('ngozi', 'Yes, I approved her permit. Yes, I also signed the complaint about her. It’s a small office.'), L('ngozi', 'They vote tomorrow on fencing the square. They think nobody uses it.'), L('you', 'So let’s use it.'), L('ngozi', 'I’ll be at that window with the whole committee. Give them something to look at.')],
    steps: [{ do: 'grind', on: 'handrail', at: [-32, 36], r: 14, text: 'Grind a handrail on the monument steps' }, { do: 'grind', on: 'ledge', at: [-44, 36], r: 20, text: 'Grind a ledge up on the monument' }, { do: 'combo', points: 900, at: [-38, 33], r: 30, text: 'Finish with a 900-point combo in the square' }],
    outro: [L('ngozi', 'The chairman spilled his tea. The fence is “deferred”.'), L('ngozi', 'She left this in my out-tray, addressed to nobody. Alhaji Musa saw her last. He’s by the water when the sky is clear. Tonight it will be very clear.')], tape: 'Tape four: the square' },
  { id: 'lagos-5', world: 'lagos', title: 'The night the sky fell', giver: 'alhaji', night: true,
    brief: [L('alhaji', 'Sit. Look up. My father called this the night the sky pays its debts.'), L('you', 'Remi filmed it?'), L('alhaji', 'She waited a year for it. One line along the water, under all of that. And at the last push she stopped, and packed the camera.'), L('alhaji', 'She said, “It isn’t finished, and I don’t know how it ends.” So show me. How does it end?')],
    steps: [{ do: 'go', at: [-16, 63.6], r: 4, text: 'Go to the start of the promenade' }, { do: 'grind', on: 'ledge', at: [-10, 67], r: 60, text: 'Grind the lagoon wall' }, { do: 'combo', points: 1500, at: [-10, 60], r: 60, text: 'Land Remi’s line: 1,500 points in one combo' }],
    outro: [L('alhaji', 'Ah. So that is how.'), L('alhaji', 'Five of six. She posted it to me from New York with no return address, only a drawing of some steps.'), L('you', 'I know those steps.'), L('femi', 'Wait. You’re not going on that old thing. I painted you one.')], tape: 'Tape five: the lagoon', board: 'lagoon' },
  /* --------------------------------- New York --------------------------------- */
  { id: 'newyork-1', world: 'newyork', title: 'Three frames left', giver: 'june',
    brief: [L('june', 'Hold still. No, you were better moving.'), L('you', 'I’m looking for someone who filmed here. Remi.'), L('june', 'Then you’re looking for whoever has my light meter.'), L('june', 'I’ve got three frames left on this roll. Give me three pictures worth printing and I’ll tell you what I know.')],
    steps: [{ do: 'trick', want: 'flip', at: [18, 40], r: 9, text: 'First frame: land a flip in the pocket park' }, { do: 'grind', on: 'ledge', at: [18, 37], r: 16, text: 'Second frame: grind a ledge in the park' }, { do: 'trick', want: 'any', at: [-28, 27], r: 20, count: 2, text: 'Third frame: two tricks in the schoolyard' }],
    outro: [L('june', 'Got it. That last one might even be good.'), L('june', 'She rented my darkroom last winter. Paid in dumplings. She’d started cutting something, then she stopped coming.'), L('june', 'Ask Theo. He still delivers to wherever she is. He won’t say where.')] },
  { id: 'newyork-2', world: 'newyork', title: 'Thirty minutes or it’s free', giver: 'theo',
    brief: [L('theo', 'Remi? Can’t help you. Customer privacy. It’s practically the law.'), L('theo', 'Also my bike’s gone, I’ve got four pies on the counter, and one of them might be hers.'), L('you', 'Which one?'), L('theo', 'See, that’s the thing. You’d have to deliver all four.')],
    steps: [{ do: 'route', gates: [[-9, 1], [-24, -2.6], [-44, -2.6], [-26, 2.6], [0, 0], [16, 2.6], [40, 2.6], [22, -2.6], [2, -8], [2, -30], [14, -30]], seconds: 85, text: 'Deliver the pizzas' }],
    outro: [L('you', 'Two pepperoni, one plain, and one left on the courthouse steps for “whoever”.'), L('theo', 'Huh. Yeah. She does that. Leaves one for the guard.'), L('theo', 'You didn’t hear it from me. Talk to Ray first, though. He’s got her tripod.')] },
  { id: 'newyork-3', world: 'newyork', title: 'Wet concrete', giver: 'ray',
    brief: [L('ray', 'Park’s closed. We’re resurfacing.'), L('you', 'It looks finished.'), L('ray', 'It’s finished when I say. I’ve got nobody to test it, and the last person who did wrote her name in it.'), L('ray', 'It’s over there by the pad. R-E-M-I. I was mad for a week. Then I sealed over it so it’d stay.')],
    steps: [{ do: 'go', at: [34.5, -62.4], r: 3, text: 'Find the pad under the bridge' }, { do: 'grind', on: 'ledge', at: [34, -64], r: 14, text: 'Grind a ledge in the park' }, { do: 'combo', points: 1100, at: [35, -62], r: 28, text: 'Test it properly: 1,100 points in one combo' }],
    outro: [L('ray', 'No cracks. That’s a pass.'), L('ray', 'Take the tripod back to her, would you? She said she was done with it. Nobody who’s done looks at a thing like that.')] },
  { id: 'newyork-4', world: 'newyork', title: 'Courthouse hours', giver: 'walt',
    brief: [L('walt', 'No skating on the steps.'), L('you', 'I’m only here to give someone a tripod.'), L('walt', 'Tall girl, brown cardigan, sits right there till closing? She hasn’t taken that camera out in a year.'), L('walt', 'I go round the back at ten past. Takes me about as long as it takes you to do something she couldn’t ignore. Rail’s been waxed. I don’t know who’d do such a thing.')],
    steps: [{ do: 'grind', on: 'handrail', at: [24, -28.5], r: 16, text: 'Grind a courthouse handrail' }, { do: 'trick', want: 'flip', at: [18, -28], r: 18, text: 'Flip the board at the bottom of the steps' }, { do: 'grind', on: 'ledge', at: [30, -28], r: 24, text: 'Grind one of the courthouse ledges' }],
    outro: [L('walt', 'I was gone eleven minutes. Quiet night.'), L('walt', 'She stood up, though. First time in a year. Said to tell you: tonight, when the sky starts.')] },
  { id: 'newyork-5', world: 'newyork', title: 'Unfinished line', giver: 'remi', night: true,
    brief: [L('remi', 'You carried that tripod all the way here. And five tapes. I thought they were thrown out.'), L('you', 'Nobody threw them out. Not one of them.'), L('remi', 'I couldn’t find the ending. I filmed until I was filming nothing, so I stopped.'), L('you', 'Alhaji says you packed up one push too early.'), L('remi', '…He would. All right. It’s starting. Down the steps, under all of that. I’ve got nine minutes of tape.')],
    steps: [{ do: 'go', at: [33, -28.5], r: 5, text: 'Get to the top of the steps' }, { do: 'grind', on: 'handrail', at: [24, -28.5], r: 18, text: 'Grind the rail down the steps' }, { do: 'combo', points: 2000, at: [22, -28], r: 34, text: 'Finish the line: 2,000 points in one combo' }],
    outro: [L('remi', 'Got it.'), L('remi', 'I got it. That’s the end. It was never one line, was it? It was everybody who kept a piece of it.'), L('you', 'So what do we call it?'), L('remi', 'It already has a name. Take the old board. I won’t need it, I’ll be behind the camera.')], tape: 'Tape six: finished', board: 'plank' },
];
export const missionsIn = (w: WorldId) => MISSIONS.filter((m) => m.world === w);
