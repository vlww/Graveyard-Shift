// Shared input contract (design §src/input). Every device source (keyboard +
// mouse now, touch in task 18) implements InputSource so the loop can poll it
// without knowing which device produced the commands.
import type { InputCommand, Vec2 } from "../game/types";

export type { InputCommand, Vec2 };

export interface InputSource {
  /**
   * Current commands. Held flags (move/fire) reflect keys down right now; edge
   * flags (insertCoin/toggleCamera) are true for exactly one poll after the
   * triggering press. Returns the SAME object every call: read it, don't keep it.
   */
  poll(): InputCommand;
  /**
   * Last pointer position in [-1, 1], x right-positive, y up-positive, relative
   * to the viewport. Returns the SAME object every call.
   */
  mousePos(): Vec2;
  /** Remove all listeners. */
  dispose(): void;
}
