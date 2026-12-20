# GateCraft Lite — Digital Logic Simulator

An interactive, browser-based digital logic simulator built using HTML, CSS, and JavaScript.

## Overview

GateCraft Lite allows users to design and simulate digital logic circuits in a visual workspace. It helps learners understand how logic gates work and how digital circuits process binary signals.

## Features

- Interactive grid-based circuit workspace
- Drag-and-drop logic components
- AND, OR, NOT, and XOR gates
- Toggle Input and LED Output components
- Visual HIGH (1) and LOW (0) signal states
- Connect gates using interactive wires
- Play, Pause, and Single-Step simulation controls
- Adjustable simulation tick speed
- SR Latch and Half Adder circuit presets
- JSON circuit export and import
- Automatic saving using browser localStorage

## Technologies Used

- HTML5
- CSS3
- Vanilla JavaScript
- Browser Local Storage
- JSON

## Getting Started

### Run Locally

1. Clone this repository:

   ```bash
   git clone https://github.com/anushkaramteke/GateCraft-Lite.git
   ```

2. Open the project folder.
3. Open `index.html` in a browser.

No additional dependencies or installations are required.

## Live Demo

Coming soon — deployed using GitHub Pages.

## Project Structure

```text
GateCraft-Lite/
├── index.html
├── styles.css
├── script.js
└── README.md
```

## Future Improvements

- More advanced digital components
- Additional circuit presets
- Improved circuit visualization
- More simulation and debugging tools

## Author

Created as a digital logic simulation project for a competition.

## Technical Deep Dive — Competition Questions

### Question 01: Explain two ticks of an SR Latch using `step()`.

The simulation function in my JavaScript source is named `step()`. It uses two maps: `snapMap` and `nextMap`.

The purpose is to calculate every node's next output from the same previous state before updating any node.

**Initial SR Latch state:**

- S (`n1`) = 0
- R (`n2`) = 0
- Q (`n3`) = 0
- Q̄ (`n4`) = 1

**Example: Set operation (S = 1, R = 0).**

First, the input S is toggled HIGH.

**Tick 1:**

1. `snapMap` captures the current outputs of all nodes.
2. Each node reads its connected inputs from `snapMap`.
3. `evaluate(n, vals)` calculates the next output.
4. The results are stored in `nextMap`.
5. Only after all calculations finish, the code updates `n.prev` and `n.out`.

For the two NOR gates:

- Q next = NOT (R OR previous Q̄) = NOT (0 OR 1) = 0.
- Q̄ next = NOT (S OR previous Q) = NOT (1 OR 0) = 0.

Both NOR outputs become 0 after this tick.

**Tick 2:**

The new snapshot contains Q = 0 and Q̄ = 0.

- Q next = NOT (0 OR 0) = 1.
- Q̄ next = NOT (1 OR 0) = 0.

The latch has now reached the Set state: Q = 1 and Q̄ = 0.

The LED nodes read the previous snapshot too, so their displayed values can take another tick to reflect the new gate outputs.

**Why use a second buffer?**

If wire values or node outputs were updated immediately while iterating through the nodes, later nodes could read values already changed during the same tick.

This would make simulation results depend on the order in which nodes are stored in the array. Feedback circuits such as the SR Latch could behave inconsistently.

Using `snapMap` for reading and `nextMap` for calculating results ensures that every node uses the same previous state.

Relevant functions: `step()`, `evaluate()`, `serializeOutputs()`.

### Question 02: What happens when a gate with three attached wires is deleted?

The deletion is handled by `deleteSelected()`.

When a node is selected and deleted, the code performs the following cleanup:

1. Finds the selected node using `nodeBy(selected)`.
2. Calls `pushUndo()` to preserve the previous circuit state.
3. Removes the selected node from the `nodes` array:

   `nodes = nodes.filter(n => n.id !== selected);`

4. Removes every wire connected to that node, whether it is an incoming or outgoing wire:

   `wires = wires.filter(w => w.from !== selected && w.to !== selected);`

5. Cancels an unfinished wire operation if `wireStart` refers to the deleted node.
6. Clears the selected node reference.
7. Calls `resetOscillationTracker()` to reset the simulation's feedback tracking.
8. Calls `render()` to redraw the workspace without the deleted node or its attached wires.
9. Calls `saveNow()` to update localStorage.
10. Displays a confirmation message.

Therefore, if a gate has three attached wires, all three are removed from the circuit state and disappear when the workspace is rendered again.

**How do I prevent ID clashes after JSON import?**

The function `validateAndNormalize(data)` checks the imported nodes and finds the largest existing numeric node ID.

It uses:

`/^n(\d+)$/`

to identify IDs such as `n1`, `n2`, and `n15`.

It calculates `maxIdNum`, then sets the next sequence value using:

`seq: Math.max(parsedSeq, maxIdNum + 1)`

When a new node is created, `addNode()` assigns its ID using:

`id: 'n' + seq++`

For example, if the imported circuit contains `n1`, `n2`, and `n8`, the next automatically generated ID will be at least `n9`.

This prevents newly created nodes from clashing with the imported nodes that follow the `n<number>` naming format.

Relevant functions: `deleteSelected()`, `pushUndo()`, `render()`, `saveNow()`, `validateAndNormalize()`, and `addNode()`.

Screenshots:
SR Latch<img width="1920" height="897" alt="Screenshot (583)" src="https://github.com/user-attachments/assets/f81f0fe6-595a-49b7-a2e0-eb61dba0d0f9" />
Ring Oscillation<img width="1906" height="916" alt="Screenshot (584)" src="https://github.com/user-attachments/assets/f03cd608-6c59-4122-b2de-c393dc7e16ea" />
Half Adder<img width="1920" height="912" alt="Screenshot (585)" src="https://github.com/user-attachments/assets/b261c4a0-98cc-470d-b053-535882065eae" />

