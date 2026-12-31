# Unfinished Line

A skateboarding story that runs in the browser. Two open districts (Lagos and New York), a practice plaza, four riders, five boards, ten missions, a live meteor shower after dark, and Storm run: a helmet-camera race down a rain-soaked bridge into a container port. Next.js App Router, TypeScript, raw three.js.

```bash
npm ci
npm run dev        # http://localhost:3000
npm run build && npm start
npm test           # physics, both cities, the whole story, the race and the controls
```

It plays with a keyboard, a gamepad or a touch screen, in any browser with WebGL 2.

## Playing

| Key | Does |
| --- | --- |
| W / S | Push, brake (S while carving is a powerslide) |
| A / D | Carve, or balance a grind or manual |
| Hold Space, let go | Ollie. In the air, Space catches the board |
| Q / E, J / L | Kickflip, heelflip, pop shuvit, frontside shuvit |
| Left / Right | Spin in the air |
| S or W while landing | Manual, nose manual |
| V | Step off or onto the board |
| Shift | Run, on foot |
| F | Talk |
| Drag the mouse | Look around |
| M, Esc, P, R | Map, pause, photo mode, back to the start point |

Every key can be changed in Settings, or under Controls while paused. Choosing a key that's already in use swaps the two. Esc always pauses.

### On a phone

Best held sideways. The left thumb steers: put it down anywhere on that side. Up pushes, down brakes. Hold Ollie and let go to jump, and tap a flip in the air. Drag anywhere else to look around, and pinch to zoom in photo mode. Settings, or Controls while paused, lets you drag each button to a new place, resize them all or swap sides; upright and sideways are kept separately. Textures, shadows and lens effects are lighter on phones.

### Storm run

On the main menu. A and D steer, W tucks for speed, S brakes, Space hops a works barrier, R starts again. Meteors fall on the road about two and a half seconds before you reach them: steer round, or hop once they've landed. Hitting one halves your speed. Sitting close behind another rider gives you a slipstream. Your best time is kept.

Gamepad: left stick steers or walks, A pops, X and B flip, Y steps off the board, D-pad up talks.

Progress is kept in the browser's local storage.

## How it is put together

```
src/app, src/components   Next.js shell and interface. React never renders inside the game loop.
src/game/engine.ts        Loads places, riders and boards; runs the frame; talks to the interface.
src/game/physics.ts       Fixed 1/120 s simulation: skating, grinding, walking, bails, traffic.
src/game/world.ts         Colliders. What you see is extruded from the same profiles you hit.
src/game/city.ts          Loads a baked district and its surface shaders.
src/game/people.ts        Characters, recorded motion, faces.
src/game/traffic.ts       Cars that stop for you, and people out walking.
src/game/story.ts         Every character, line of dialogue and mission. Edit this to change the story.
src/game/director.ts      Watches what you do and moves the current mission on. Saves progress.
src/game/meteors.ts       The meteor shower.
src/game/storm-track.ts   Storm run's road, as a list of lengths, bends and slopes. Change it here.
src/game/storm-race.ts    The race: ten riders, steering, contact, slipstream. No drawing.
src/game/storm*.ts        Its scene, weather, racers and helmet-camera lens.
src/game/keys.ts          Which key does what, and where the touch buttons are.
src/game/device.ts        What changes on a phone.
src/game/roster.ts        Riders, boards and what their stats do.
```

`src/game` does not import React or Next, so it can be mounted by any framework.

## Changing a city

The districts are code, in `tools/city`. Python needs `bpy`, `numpy` and `opencv-python-headless`.

```bash
npx tsx tools/city/export.ts lagos /tmp/bake
cp /tmp/bake/lagos.layout.json public/assets/lagos/layout.json
python3 tools/bake_city.py lagos /tmp/bake public/assets/lagos <sky.hdr> quick   # 'full' for the final light
```

`quick` takes a couple of minutes on two CPU cores; `full` takes about half an hour.

To add a mission, append to `MISSIONS` in `src/game/story.ts` and run `npm test`. The tests check that everyone stands somewhere sensible, every objective is reachable, and that a robot skater can get onto every rail a mission asks for.

Sources and licences: `CREDITS.md`.
