import { EventBus, GameEvent } from "../core/EventBus";
import {
  MAX_UPGRADE_AMOUNT,
  PlayerBuildableUnitType,
  STRUCTURE_BULK_STEPS,
  UnitType,
} from "../core/game/Game";
import { UserSettings } from "../core/game/UserSettings";
import { Platform } from "./Platform";
import { UIState } from "./UIState";
import { ReplaySpeedMultiplier } from "./utilities/ReplaySpeedMultiplier";
import { GameView, UnitView } from "./view";

export class MouseUpEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly shiftKey: boolean = false,
  ) {}
}

export class MouseOverEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}
export class TouchEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/**
 * Event emitted when one or more warships are selected or deselected.
 * For single selection: unit is set, units is empty.
 * For multi selection: units contains all selected warships, unit is null.
 * For deselection: isSelected is false.
 */
export class UnitSelectionEvent implements GameEvent {
  constructor(
    public readonly unit: UnitView | null,
    public readonly isSelected: boolean,
    public readonly units: UnitView[] = [],
  ) {}
}

export class MouseDownEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class MouseMoveEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class ContextMenuEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/** Zoom sensitivity: scale is divided by `1 + delta / ZOOM_DELTA_DIVISOR`. */
export const ZOOM_DELTA_DIVISOR = 600;

export class ZoomEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly delta: number,
  ) {}
}

export class DragEvent implements GameEvent {
  constructor(
    public readonly deltaX: number,
    public readonly deltaY: number,
  ) {}
}

export class AlternateViewEvent implements GameEvent {
  constructor(public readonly alternateView: boolean) {}
}

export class CloseViewEvent implements GameEvent {}

export class RefreshGraphicsEvent implements GameEvent {}

export class ToggleRenderDebugGuiEvent implements GameEvent {}

export class TogglePerformanceOverlayEvent implements GameEvent {}

export class ToggleStructureEvent implements GameEvent {
  constructor(
    public readonly structureTypes: PlayerBuildableUnitType[] | null,
  ) {}
}

export class ConfirmGhostStructureEvent implements GameEvent {}

export class SwapRocketDirectionEvent implements GameEvent {
  constructor(public readonly rocketDirectionUp: boolean) {}
}

/**
 * Emitted while the user is dragging a defense-post line (ghost is a
 * defense post and the left button is held while moving past the drag
 * threshold). `start` is the pointer-down position, `end` the live cursor.
 */
export class DefensePostLineUpdateEvent implements GameEvent {
  constructor(
    public readonly startX: number,
    public readonly startY: number,
    public readonly endX: number,
    public readonly endY: number,
  ) {}
}

/** Emitted when the user releases the mouse after dragging a defense-post line. */
export class DefensePostLineCompleteEvent implements GameEvent {
  constructor(
    public readonly startX: number,
    public readonly startY: number,
    public readonly endX: number,
    public readonly endY: number,
  ) {}
}

/**
 * Emitted when the pointer goes down on a HUD build hotbar icon whose unit is
 * already the active ghost. Lets a hold-and-drag gesture that starts on the
 * icon (e.g. the defense-post slot) continue as a map build drag instead of
 * being swallowed by the HUD.
 */
export class BeginBuildDragEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly unitType: UnitType,
  ) {}
}

/** Emitted while the user is drawing a shift+drag selection rectangle */
export class WarshipSelectionBoxUpdateEvent implements GameEvent {
  constructor(
    public readonly startX: number,
    public readonly startY: number,
    public readonly endX: number,
    public readonly endY: number,
  ) {}
}

/** Emitted when the user releases the mouse after drawing a selection rectangle */
export class WarshipSelectionBoxCompleteEvent implements GameEvent {
  constructor(
    public readonly startX: number,
    public readonly startY: number,
    public readonly endX: number,
    public readonly endY: number,
  ) {}
}

/** Emitted when the selection box is cancelled (e.g. Escape or no drag) */
export class WarshipSelectionBoxCancelEvent implements GameEvent {}

/**
 * Emitted while the user is drawing a ctrl+drag rectangle to exclude a region
 * of the frontline from an ongoing conquest attempt.
 */
export class AvoidConquestBoxUpdateEvent implements GameEvent {
  constructor(
    public readonly startX: number,
    public readonly startY: number,
    public readonly endX: number,
    public readonly endY: number,
  ) {}
}

/** Emitted when the user releases the mouse after drawing an avoid-conquest rectangle. */
export class AvoidConquestBoxCompleteEvent implements GameEvent {
  constructor(
    public readonly startX: number,
    public readonly startY: number,
    public readonly endX: number,
    public readonly endY: number,
  ) {}
}

/** Emitted when the avoid-conquest selection is cancelled (e.g. Escape or no drag). */
export class AvoidConquestBoxCancelEvent implements GameEvent {}

/** Emitted when the player triggers select-all-warships hotkey */
export class SelectAllWarshipsEvent implements GameEvent {}

/** Emitted when a touch long-press is detected (shows crosshair indicator) */
export class TouchLongPressStartEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class ShowBuildMenuEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}
export class ShowEmojiMenuEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class DoBoatAttackEvent implements GameEvent {}

export class DoGroundAttackEvent implements GameEvent {}

export class DoRetaliateAttackEvent implements GameEvent {}

export class DoRequestAllianceEvent implements GameEvent {}

export class DoBreakAllianceEvent implements GameEvent {}

export class AttackRatioEvent implements GameEvent {
  constructor(public readonly attackRatio: number) {}
}

export class ReplaySpeedChangeEvent implements GameEvent {
  constructor(public readonly replaySpeedMultiplier: ReplaySpeedMultiplier) {}
}

export class TogglePauseIntentEvent implements GameEvent {}

export class GameSpeedUpIntentEvent implements GameEvent {}

export class GameSpeedDownIntentEvent implements GameEvent {}

export class CenterCameraEvent implements GameEvent {
  constructor() {}
}

export class AutoUpgradeEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class ToggleCoordinateGridEvent implements GameEvent {
  constructor(public readonly enabled: boolean) {}
}

export class CreateFleetEvent implements GameEvent {
  constructor(public readonly unitIds: number[]) {}
}

export class TickMetricsEvent implements GameEvent {
  constructor(
    public readonly tickExecutionDuration?: number,
    public readonly tickDelay?: number,
  ) {}
}

interface KeybindEntry {
  handler: (e: KeyboardEvent) => void;
  conditions: Array<(e: KeyboardEvent) => boolean>;
}

const BUILD_KEY_ROW_PAIRS: ReadonlyArray<
  readonly [PlayerBuildableUnitType, PlayerBuildableUnitType]
> = [
  [UnitType.City, UnitType.Warship],
  [UnitType.Factory, UnitType.MissileShip],
  [UnitType.Port, UnitType.MissileDefenseShip],
  [UnitType.DefensePost, UnitType.HangarShip],
  [UnitType.MissileSilo, UnitType.AtomBomb],
  [UnitType.SAMLauncher, UnitType.HydrogenBomb],
];

/**
 * WebKit's non-standard `GestureEvent`, fired for trackpad pinch in Safari.
 * Other browsers synthesize a ctrl+wheel event instead, handled in onScroll.
 * Not in `lib.dom.d.ts`, so declared here.
 *
 * @see https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/HandlingEvents/HandlingEvents.html
 */
interface WebKitGestureEvent extends Event {
  /** Cumulative pinch scale since `gesturestart`, which reports 1.0. */
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}

export class InputHandler {
  private lastPointerX: number = 0;
  private lastPointerY: number = 0;

  private lastPointerDownX: number = 0;
  private lastPointerDownY: number = 0;

  private pointers: Map<number, PointerEvent> = new Map();

  private lastPinchDistance: number = 0;

  // Scale of the in-progress Safari pinch, or null when no gesture is active.
  private lastGestureScale: number | null = null;

  private pointerDown: boolean = false;
  // True when the current press started on a HUD hotbar build icon (see
  // BeginBuildDragEvent). Such a press must not fall through to a build click
  // unless it turned into a map drag.
  private pointerDownFromHud: boolean = false;

  private alternateView = false;

  // Warship selection box state
  private selectionBoxActive: boolean = false;
  // True while warships are selected via box (waiting for move target click)
  private multiSelectionActive: boolean = false;
  // True while any warship/boat is selected (single or multi) — right-click
  // cancels the selection instead of opening the context menu (#4692).
  private unitSelectionActive: boolean = false;
  // Currently selected warship IDs (for fleet creation via Enter)
  private selectedWarshipIds: number[] = [];

  // Defense-post line drag state (hold left mouse + drag while a defense
  // post ghost is active).
  private defenseLineActive = false;

  // Avoid-conquest selection state (hold ctrl + left mouse + drag).
  private avoidConquestBoxActive = false;

  // Touch long-press state
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressActive: boolean = false;
  private suppressNextTap: boolean = false;
  private readonly LONG_PRESS_MS = 800;

  private moveInterval: NodeJS.Timeout | null = null;
  private activeKeys = new Set<string>();
  private keybinds: Record<string, string> = {};
  private keybindAndEvent: Array<[string, KeybindEntry]> = [];
  private capsLockActive = false;
  private coordinateGridEnabled = false;

  private readonly PAN_SPEED = 5;
  private readonly ZOOM_SPEED = 10;
  private readonly DRAG_THRESHOLD_PX = 10;

  private readonly userSettings: UserSettings = new UserSettings();

  constructor(
    private gameView: GameView,
    public uiState: UIState,
    private canvas: HTMLElement,
    private eventBus: EventBus,
  ) {}

  initialize() {
    this.keybinds = this.userSettings.keybinds(Platform.isMac);

    this.addKeybindAndEvent(this.keybinds.boatAttack, () => {
      this.eventBus.emit(new DoBoatAttackEvent());
    });
    this.addKeybindAndEvent(this.keybinds.groundAttack, () => {
      this.eventBus.emit(new DoGroundAttackEvent());
    });
    this.addKeybindAndEvent(this.keybinds.retaliateAttack, () => {
      this.eventBus.emit(new DoRetaliateAttackEvent());
    });
    this.addKeybindAndEvent(this.keybinds.centerCamera, () => {
      this.eventBus.emit(new CenterCameraEvent());
    });
    this.addKeybindAndEvent(this.keybinds.selectAllWarships, () => {
      this.eventBus.emit(new SelectAllWarshipsEvent());
    });
    this.addKeybindAndEvent(this.keybinds.requestAlliance, () => {
      this.eventBus.emit(new DoRequestAllianceEvent());
    });
    this.addKeybindAndEvent(this.keybinds.breakAlliance, () => {
      this.eventBus.emit(new DoBreakAllianceEvent());
    });
    this.addKeybindAndEvent(
      this.keybinds.pauseGame,
      () => {
        this.eventBus.emit(new TogglePauseIntentEvent());
      },
      (e: KeyboardEvent) => !e.repeat,
    );
    this.addKeybindAndEvent(
      this.keybinds.gameSpeedUp,
      () => {
        this.eventBus.emit(new GameSpeedUpIntentEvent());
      },
      (e: KeyboardEvent) => !e.repeat,
    );
    this.addKeybindAndEvent(
      this.keybinds.gameSpeedDown,
      () => {
        this.eventBus.emit(new GameSpeedDownIntentEvent());
      },
      (e: KeyboardEvent) => !e.repeat,
    );
    this.addKeybindAndEvent(this.keybinds.attackRatioDown, () => {
      const increment = this.userSettings.attackRatioIncrement();
      this.eventBus.emit(new AttackRatioEvent(-increment));
    });
    this.addKeybindAndEvent(this.keybinds.attackRatioUp, () => {
      const increment = this.userSettings.attackRatioIncrement();
      this.eventBus.emit(new AttackRatioEvent(increment));
    });
    this.addKeybindAndEvent(this.keybinds.swapDirection, () => {
      const nextDirection = !this.uiState.rocketDirectionUp;
      this.eventBus.emit(new SwapRocketDirectionEvent(nextDirection));
    });
    this.addKeybindAndEvent("Shift+KeyD", () => {
      this.eventBus.emit(new TogglePerformanceOverlayEvent());
    });
    this.addKeybindAndEvent(this.keybinds.toggleView, () => {
      this.alternateView = false;
      this.eventBus.emit(new AlternateViewEvent(false));
    });
    const resetKey = this.keybinds.resetGfx ?? "KeyR";
    this.addKeybindAndEvent(
      resetKey,
      () => {
        this.eventBus.emit(new RefreshGraphicsEvent());
      },
      (e: KeyboardEvent) => {
        if (
          this.keybinds.altKey === "AltLeft" ||
          this.keybinds.altKey === "AltRight"
        ) {
          return e.altKey && !e.ctrlKey;
        }
        if (
          this.keybinds.altKey === "ControlLeft" ||
          this.keybinds.altKey === "ControlRight"
        ) {
          return e.ctrlKey;
        }
        if (
          this.keybinds.altKey === "ShiftLeft" ||
          this.keybinds.altKey === "ShiftRight"
        ) {
          return e.shiftKey;
        }
        if (
          this.keybinds.altKey === "MetaLeft" ||
          this.keybinds.altKey === "MetaRight"
        ) {
          return e.metaKey;
        }
        return this.activeKeys.has(this.keybinds.altKey);
      },
    );

    let buildKeybinds: string[] = [
      "buildCity",
      "buildFactory",
      "buildPort",
      "buildDefensePost",
      "buildMissileSilo",
      "buildSamLauncher",
      "buildTollhouse",
      "buildRailroadCenter",
      "buildAtomBomb",
      "buildHydrogenBomb",
      "buildWarship",
      "BuildMissileCarrier",
      "BuildAACarrier",
      "BuildHangar",
      "buildMIRV",
    ];
    buildKeybinds = buildKeybinds.map((i: string): string => {
      return this.keybinds[i];
    });
    buildKeybinds.push(
      ...[
        "Numpad0",
        "Numpad1",
        "Numpad2",
        "Numpad3",
        "Numpad4",
        "Numpad5",
        "Numpad6",
        "Numpad7",
        "Numpad8",
        "Numpad9",
        "CapsLock+Numpad0",
        "CapsLock+Numpad1",
        "CapsLock+Numpad2",
        "CapsLock+Numpad3",
        "CapsLock+Numpad4",
        "CapsLock+Numpad5",
        "CapsLock+Numpad6",
        "CapsLock+Numpad7",
        "CapsLock+Numpad8",
        "CapsLock+Numpad9",
        "Digit0",
        "Digit1",
        "Digit2",
        "Digit3",
        "Digit4",
        "Digit5",
        "Digit6",
        "Digit7",
        "Digit8",
        "Digit9",
      ],
    );
    buildKeybinds.push(
      ...buildKeybinds.map((t) => {
        return "Shift+" + t;
      }),
    );
    buildKeybinds = [...new Set(buildKeybinds)].filter((v): v is string =>
      Boolean(v),
    );
    for (const i of buildKeybinds) {
      this.addKeybindAndEvent(
        i,
        (e: KeyboardEvent) => {
          const matchedBuild = this.resolveBuildKeybind(
            e.code,
            e.shiftKey,
            e.getModifierState("CapsLock"),
          );

          if (matchedBuild !== null) {
            this.setGhostStructure(matchedBuild);
          }
        },
        () => this.canUseBuildKeybinds(),
        (e: KeyboardEvent) => this.keybindMatchesBuildEvent(e, i),
        (e: KeyboardEvent) =>
          this.resolveBuildKeybind(
            e.code,
            e.shiftKey,
            e.getModifierState("CapsLock"),
          ) !== null,
      );
    }
    // Listen for warship selection to change cursor
    this.eventBus.on(UnitSelectionEvent, (e) => {
      this.unitSelectionActive =
        e.isSelected && (e.unit !== null || (e.units ?? []).length > 0);
      if (e.isSelected && (e.units ?? []).length > 0) {
        // Multi-selection active
        this.multiSelectionActive = true;
        this.selectedWarshipIds = e.units.map((u) => u.id());
        this.canvas.style.cursor = "crosshair";
      } else if (e.isSelected) {
        // Single warship selected — cursor crosshair, but not multi
        this.multiSelectionActive = false;
        this.selectedWarshipIds = e.unit ? [e.unit.id()] : [];
        this.canvas.style.cursor = "crosshair";
      } else {
        // Deselected
        this.multiSelectionActive = false;
        this.selectedWarshipIds = [];
        if (!this.selectionBoxActive) {
          this.canvas.style.cursor = "";
        }
      }
    });

    // A build drag that starts on a HUD hotbar icon: take over pointer tracking
    // so the subsequent window pointermove can draw a defense-post line.
    this.eventBus.on(BeginBuildDragEvent, (e) => {
      if (e.unitType !== UnitType.DefensePost) return;
      if (this.uiState.ghostStructure !== e.unitType) return;
      this.pointerDown = true;
      this.pointerDownFromHud = true;
      this.lastPointerX = e.x;
      this.lastPointerY = e.y;
      this.lastPointerDownX = e.x;
      this.lastPointerDownY = e.y;
    });

    this.canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    window.addEventListener("pointerup", (e) => this.onPointerUp(e));
    window.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    this.canvas.addEventListener(
      "wheel",
      (e) => {
        this.onScroll(e);
        this.onShiftScroll(e);
        e.preventDefault();
      },
      { passive: false },
    );
    // Safari trackpad pinch, which fires no ctrl+wheel event.
    this.canvas.addEventListener(
      "gesturestart",
      (e) => {
        e.preventDefault();
        this.lastGestureScale = (e as WebKitGestureEvent).scale;
      },
      { passive: false },
    );
    this.canvas.addEventListener(
      "gesturechange",
      (e) => {
        e.preventDefault();
        this.onGestureChange(e as WebKitGestureEvent);
      },
      { passive: false },
    );
    this.canvas.addEventListener(
      "gestureend",
      (e) => {
        e.preventDefault();
        this.lastGestureScale = null;
      },
      { passive: false },
    );
    window.addEventListener("pointermove", this.onPointerMove.bind(this));
    this.canvas.addEventListener("contextmenu", (e) => this.onContextMenu(e));
    window.addEventListener("mousemove", (e) => {
      if (e.movementX || e.movementY) {
        this.eventBus.emit(new MouseMoveEvent(e.clientX, e.clientY));
      }
    });
    // Clear all tracked keys when the window loses focus so keys that had
    // their keyup swallowed by the browser (e.g. cmd+zoom) don't stay stuck.
    // Also release the hold-to-view state and any active pointer/drag state
    // so the alternate view and drags aren't left latched when focus returns.
    window.addEventListener("blur", () => {
      this.activeKeys.clear();
      if (this.alternateView) {
        this.alternateView = false;
        this.eventBus.emit(new AlternateViewEvent(false));
      }
      this.pointerDown = false;
      this.pointerDownFromHud = false;
      this.pointers.clear();
      this.lastGestureScale = null;
      if (this.longPressTimer !== null) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
      this.longPressActive = false;
      this.suppressNextTap = false;
      this.defenseLineActive = false;
      if (this.avoidConquestBoxActive) {
        this.avoidConquestBoxActive = false;
        this.eventBus.emit(new AvoidConquestBoxCancelEvent());
      }
      if (this.selectionBoxActive || this.multiSelectionActive) {
        this.selectionBoxActive = false;
        this.multiSelectionActive = false;
        this.eventBus.emit(new WarshipSelectionBoxCancelEvent());
      }
      this.canvas.style.cursor = "";
    });
    this.pointers.clear();

    this.moveInterval = setInterval(() => {
      let deltaX = 0;
      let deltaY = 0;

      // Skip if select warship modifier is held down
      if (this.activeKeys.has(this.keybinds.boxSelectWarships)) {
        return;
      }

      if (
        this.activeKeys.has(this.keybinds.moveUp) ||
        this.activeKeys.has("ArrowUp")
      )
        deltaY += this.PAN_SPEED;
      if (
        this.activeKeys.has(this.keybinds.moveDown) ||
        this.activeKeys.has("ArrowDown")
      )
        deltaY -= this.PAN_SPEED;
      if (
        this.activeKeys.has(this.keybinds.moveLeft) ||
        this.activeKeys.has("ArrowLeft")
      )
        deltaX += this.PAN_SPEED;
      if (
        this.activeKeys.has(this.keybinds.moveRight) ||
        this.activeKeys.has("ArrowRight")
      )
        deltaX -= this.PAN_SPEED;

      if (deltaX || deltaY) {
        this.eventBus.emit(new DragEvent(deltaX, deltaY));
      }

      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;

      if (
        this.activeKeys.has(this.keybinds.zoomOut) ||
        this.activeKeys.has("Minus") ||
        this.activeKeys.has("NumpadSubtract")
      ) {
        this.eventBus.emit(new ZoomEvent(cx, cy, this.ZOOM_SPEED));
      }
      if (
        this.activeKeys.has(this.keybinds.zoomIn) ||
        this.activeKeys.has("Equal") ||
        this.activeKeys.has("NumpadAdd")
      ) {
        this.eventBus.emit(new ZoomEvent(cx, cy, -this.ZOOM_SPEED));
      }
    }, 1);

    window.addEventListener("keydown", (e) => {
      const isTextInput = this.isTextInputTarget(e.target);
      if (e.code === "CapsLock") {
        if (!e.repeat) {
          const modifierState = e.getModifierState("CapsLock");
          this.capsLockActive =
            modifierState === this.capsLockActive
              ? !this.capsLockActive
              : modifierState;
          if (!isTextInput && this.canUseBuildKeybinds()) {
            this.cycleBuildSelection(this.capsLockActive);
          }
        }
      } else {
        this.capsLockActive = e.getModifierState("CapsLock");
      }
      if (isTextInput && e.code !== "Escape") {
        return;
      }

      if (this.keybindMatchesEvent(e, this.keybinds.toggleView)) {
        e.preventDefault();
        if (!this.alternateView) {
          this.alternateView = true;
          this.eventBus.emit(new AlternateViewEvent(true));
        }
      }

      if (
        this.keybindMatchesEvent(e, this.keybinds.coordinateGrid) &&
        !e.repeat
      ) {
        e.preventDefault();
        this.coordinateGridEnabled = !this.coordinateGridEnabled;
        this.eventBus.emit(
          new ToggleCoordinateGridEvent(this.coordinateGridEnabled),
        );
      }

      if (e.code === "Escape") {
        e.preventDefault();
        let closedUI = false;

        if (this.uiState.ghostStructure !== null) {
          this.setGhostStructure(null);
          closedUI = true;
        }

        if (this.selectionBoxActive) {
          this.selectionBoxActive = false;
          this.eventBus.emit(new WarshipSelectionBoxCancelEvent());
          closedUI = true;
        }

        if (this.avoidConquestBoxActive) {
          this.avoidConquestBoxActive = false;
          this.eventBus.emit(new AvoidConquestBoxCancelEvent());
          closedUI = true;
        }

        this.eventBus.emit(new CloseViewEvent());

        if (
          !closedUI &&
          (this.unitSelectionActive || this.multiSelectionActive)
        ) {
          this.eventBus.emit(new UnitSelectionEvent(null, false));
        }
      }

      if (
        (e.code === "Enter" || e.code === "NumpadEnter") &&
        this.selectedWarshipIds.length > 0
      ) {
        e.preventDefault();
        this.eventBus.emit(new CreateFleetEvent([...this.selectedWarshipIds]));
        this.selectedWarshipIds = [];
        this.multiSelectionActive = false;
        this.canvas.style.cursor = "";
      } else if (
        (e.code === "Enter" || e.code === "NumpadEnter") &&
        this.uiState.ghostStructure !== null
      ) {
        e.preventDefault();
        this.eventBus.emit(new ConfirmGhostStructureEvent());
      }

      // Don't track zoom keys when a meta/ctrl modifier is held — that means
      // the browser is handling its own zoom (cmd+/cmd-) and the keyup will
      // never fire, which would leave the key stuck in activeKeys forever.
      // Also covers numpad zoom shortcuts (Ctrl+NumpadAdd/NumpadSubtract).
      const isBrowserZoomCombo =
        (e.metaKey || e.ctrlKey) &&
        (e.code === "Minus" ||
          e.code === "Equal" ||
          e.code === "NumpadAdd" ||
          e.code === "NumpadSubtract");

      const isConfiguredKeybind =
        Object.values(this.keybinds).includes(e.code) ||
        this.keybindAndEvent.some(([k]) => this.keybindMatchesEvent(e, k));

      if (isConfiguredKeybind && !isBrowserZoomCombo) {
        e.preventDefault();
      }

      if (
        !isBrowserZoomCombo &&
        [
          this.keybinds.moveUp,
          this.keybinds.moveDown,
          this.keybinds.moveLeft,
          this.keybinds.moveRight,
          this.keybinds.zoomOut,
          this.keybinds.zoomIn,
          "ArrowUp",
          "ArrowLeft",
          "ArrowDown",
          "ArrowRight",
          "Minus",
          "Equal",
          "NumpadAdd",
          "NumpadSubtract",
          this.keybinds.attackRatioDown,
          this.keybinds.attackRatioUp,
          this.keybinds.centerCamera,
          "ControlLeft",
          "ControlRight",
          this.keybinds.boxSelectWarships,
          this.keybinds.emojiMenuModifier,
          this.keybinds.buildMenuModifier,
          this.keybinds.altKey,
        ].includes(e.code)
      ) {
        this.activeKeys.add(e.code);
      }

      // warship box selection mode.
      // Don't clear ghost structure on keydown — shift+click may be used to
      // upgrade buildings (handled in BuildPreviewController).
      if (e.code === this.keybinds.boxSelectWarships) {
        this.canvas.style.cursor = "crosshair";
      }
    });
    window.addEventListener("keyup", (e) => {
      const isTextInput = this.isTextInputTarget(e.target);
      if (isTextInput && !this.activeKeys.has(e.code)) {
        return;
      }

      // When the meta (cmd) or ctrl key is released, any keys that were held
      // simultaneously will have had their keyup swallowed by the browser
      // (e.g. cmd+Plus for browser zoom). Clear zoom-related keys to
      // prevent them staying stuck in activeKeys.
      if (
        e.code === "MetaLeft" ||
        e.code === "MetaRight" ||
        e.code === "ControlLeft" ||
        e.code === "ControlRight"
      ) {
        this.activeKeys.delete("Minus");
        this.activeKeys.delete("Equal");
        this.activeKeys.delete("NumpadAdd");
        this.activeKeys.delete("NumpadSubtract");
        this.activeKeys.delete(this.keybinds.zoomIn);
        this.activeKeys.delete(this.keybinds.zoomOut);
      }

      outerLoop: for (const item of this.keybindAndEvent) {
        if (this.keybindMatchesEvent(e, item[0])) {
          for (const i of item[1].conditions) {
            if (!i(e)) {
              continue outerLoop;
            }
          }
          e.preventDefault();
          item[1].handler(e);
        }
      }
      this.activeKeys.delete(e.code);

      // Reset crosshair when Shift is released (unless selection box or multi-selection still active)
      if (
        e.code === this.keybinds.boxSelectWarships &&
        !this.selectionBoxActive &&
        !this.multiSelectionActive
      ) {
        this.canvas.style.cursor = "";
      }
    });
  }

  private onPointerDown(event: PointerEvent) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("fleet-display")) return;
    if (event.button === 1) {
      event.preventDefault();
      this.eventBus.emit(new AutoUpgradeEvent(event.clientX, event.clientY));
      return;
    }

    if (event.button > 0) {
      return;
    }

    this.pointerDown = true;
    this.pointers.set(event.pointerId, event);

    if (this.pointers.size === 1) {
      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;

      this.lastPointerDownX = event.clientX;
      this.lastPointerDownY = event.clientY;

      this.eventBus.emit(new MouseDownEvent(event.clientX, event.clientY));

      // Start long-press timer for touch devices
      if (event.pointerType === "touch") {
        this.longPressActive = false;
        if (this.longPressTimer !== null) {
          clearTimeout(this.longPressTimer);
          this.longPressTimer = null;
        }
        this.longPressTimer = setTimeout(() => {
          this.longPressTimer = null;
          this.longPressActive = true;
          this.canvas.style.cursor = "crosshair";
          this.eventBus.emit(
            new TouchLongPressStartEvent(
              this.lastPointerDownX,
              this.lastPointerDownY,
            ),
          );
        }, this.LONG_PRESS_MS);
      }
    } else if (this.pointers.size === 2) {
      // Second finger down — cancel any pending long-press to avoid
      // triggering selection mode mid-pinch
      if (this.longPressTimer !== null) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
      if (this.longPressActive) {
        this.longPressActive = false;
        this.canvas.style.cursor = "";
      }
      this.lastPinchDistance = this.getPinchDistance();
    }
  }

  onPointerUp(event: PointerEvent) {
    // Don't process clicks on HUD overlays.
    const target = event.target as HTMLElement | null;
    if (target?.closest("fleet-display")) return;
    if (event.button === 1) {
      event.preventDefault();
      return;
    }

    if (event.button > 0) {
      return;
    }
    this.pointerDown = false;
    this.pointers.clear();

    // Clean up long-press state
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    const wasLongPress = this.longPressActive;
    this.longPressActive = false;
    if (wasLongPress) {
      this.canvas.style.cursor = "";
      // If long-press fired but no drag happened (selectionBoxActive is false),
      // suppress the tap so we don't emit a spurious TouchEvent
      if (!this.selectionBoxActive) {
        this.suppressNextTap = true;
      }
    }

    // A press that began on a HUD hotbar icon only acts if it grew into a
    // defense-post line drag; otherwise the hotbar's own click handler decides.
    if (this.pointerDownFromHud) {
      this.pointerDownFromHud = false;
      if (!this.defenseLineActive) {
        return;
      }
    }

    // Complete a defense-post line drag.
    if (this.defenseLineActive) {
      this.defenseLineActive = false;
      this.eventBus.emit(
        new DefensePostLineCompleteEvent(
          this.lastPointerDownX,
          this.lastPointerDownY,
          event.clientX,
          event.clientY,
        ),
      );
      return;
    }

    // Complete selection box if it was active
    if (this.selectionBoxActive) {
      this.selectionBoxActive = false;
      const dist =
        Math.abs(event.clientX - this.lastPointerDownX) +
        Math.abs(event.clientY - this.lastPointerDownY);
      if (dist >= this.DRAG_THRESHOLD_PX) {
        this.eventBus.emit(
          new WarshipSelectionBoxCompleteEvent(
            this.lastPointerDownX,
            this.lastPointerDownY,
            event.clientX,
            event.clientY,
          ),
        );
        return;
      } else {
        this.eventBus.emit(new WarshipSelectionBoxCancelEvent());
      }
    }
    // Complete an avoid-conquest selection box (ctrl+drag).
    if (this.avoidConquestBoxActive) {
      this.avoidConquestBoxActive = false;
      const dist =
        Math.abs(event.clientX - this.lastPointerDownX) +
        Math.abs(event.clientY - this.lastPointerDownY);
      if (dist >= this.DRAG_THRESHOLD_PX) {
        this.eventBus.emit(
          new AvoidConquestBoxCompleteEvent(
            this.lastPointerDownX,
            this.lastPointerDownY,
            event.clientX,
            event.clientY,
          ),
        );
        return;
      } else {
        this.eventBus.emit(new AvoidConquestBoxCancelEvent());
      }
    }
    if (this.activeKeys.has(this.keybinds.buildMenuModifier)) {
      this.suppressNextTap = false;
      this.eventBus.emit(new ShowBuildMenuEvent(event.clientX, event.clientY));
      return;
    }
    if (this.activeKeys.has(this.keybinds.emojiMenuModifier)) {
      this.suppressNextTap = false;
      this.eventBus.emit(new ShowEmojiMenuEvent(event.clientX, event.clientY));
      return;
    }

    const dist =
      Math.abs(event.x - this.lastPointerDownX) +
      Math.abs(event.y - this.lastPointerDownY);
    if (dist < this.DRAG_THRESHOLD_PX) {
      if (event.pointerType === "touch") {
        if (this.suppressNextTap) {
          this.suppressNextTap = false;
          event.preventDefault();
          return;
        }
        this.eventBus.emit(new TouchEvent(event.x, event.y));
        event.preventDefault();
        return;
      }

      if (
        !this.userSettings.leftClickOpensMenu() ||
        event.shiftKey ||
        this.gameView.inSpawnPhase() || // No Radial Menu during spawn phase, only spawn point selection
        this.uiState.ghostStructure !== null // Block radial menu on left click if building
      ) {
        this.eventBus.emit(new MouseUpEvent(event.x, event.y, event.shiftKey));
      } else {
        this.eventBus.emit(new ContextMenuEvent(event.clientX, event.clientY));
      }
    }
  }

  private onScroll(event: WheelEvent) {
    if (!event.shiftKey) {
      const realCtrl =
        this.activeKeys.has("ControlLeft") ||
        this.activeKeys.has("ControlRight");
      if (event.ctrlKey) {
        if (!realCtrl) {
          // Pinch-to-zoom gesture (trackpad): small deltas, amplify.
          // Ignore large deltas — those are browser zoom shortcuts (cmd+/cmd-)
          // which fire synthetic wheel events we don't want to handle.
          if (Math.abs(event.deltaY) <= 10) {
            this.eventBus.emit(
              new ZoomEvent(event.x, event.y, event.deltaY * 10),
            );
          }
        }
        // Always return when ctrlKey is set — whether it's a real ctrl scroll,
        // a pinch gesture, or a browser zoom event, none should reach the
        // regular scroll path below.
        return;
      }
      // Regular scroll wheel: ignore tiny residual momentum events that macOS
      // keeps sending after a gesture ends (especially after browser zoom changes
      // devicePixelRatio, which can cause these to accumulate into runaway zoom).
      if (Math.abs(event.deltaY) < 2) return;
      if (this.uiState.ghostStructure !== null) {
        const amounts = [1, ...STRUCTURE_BULK_STEPS, MAX_UPGRADE_AMOUNT];
        const currentIndex = amounts.indexOf(this.uiState.upgradeMultiplier);
        const index =
          currentIndex === -1
            ? 0
            : Math.max(
                0,
                Math.min(
                  amounts.length - 1,
                  currentIndex + (event.deltaY < 0 ? 1 : -1),
                ),
              );
        this.uiState.upgradeMultiplier = amounts[index];
        return;
      }
      this.eventBus.emit(new ZoomEvent(event.x, event.y, event.deltaY));
    }
  }

  /**
   * `scale` is cumulative since gesturestart, so the per-event ratio is
   * `scale / lastGestureScale`. onZoom divides by `1 + delta / DIVISOR`, so
   * inverting that gives the delta reproducing the pinch ratio exactly.
   */
  private onGestureChange(event: WebKitGestureEvent) {
    if (this.lastGestureScale === null) return;

    const ratio = event.scale / this.lastGestureScale;
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    // Advance the scale before the pointer guard: if a pointer lifts mid-gesture,
    // the next event must measure from here, not re-apply zoom from gesturestart.
    this.lastGestureScale = event.scale;

    // iOS sends these alongside pointer events, which onPointerMove already
    // zooms from. A trackpad pinch registers no pointers.
    if (this.pointers.size >= 2) return;

    const delta = ZOOM_DELTA_DIVISOR * (1 / ratio - 1);
    if (delta === 0) return;
    this.eventBus.emit(new ZoomEvent(event.clientX, event.clientY, delta));
  }

  private onShiftScroll(event: WheelEvent) {
    if (event.shiftKey) {
      const scrollValue = event.deltaY === 0 ? event.deltaX : event.deltaY;
      const increment = this.userSettings.attackRatioIncrement();
      const ratio = scrollValue > 0 ? -increment : increment;
      this.eventBus.emit(new AttackRatioEvent(ratio));
    }
  }

  private onPointerMove(event: PointerEvent) {
    if (event.button === 1) {
      event.preventDefault();
      return;
    }

    if (event.button > 0) {
      return;
    }

    this.pointers.set(event.pointerId, event);

    if (!this.pointerDown) {
      this.eventBus.emit(new MouseOverEvent(event.clientX, event.clientY));
      return;
    }

    if (this.pointers.size === 1) {
      const deltaX = event.clientX - this.lastPointerX;
      const deltaY = event.clientY - this.lastPointerY;

      // Cancel long-press if finger moved significantly before timer fires
      if (this.longPressTimer !== null) {
        const moveDist =
          Math.abs(event.clientX - this.lastPointerDownX) +
          Math.abs(event.clientY - this.lastPointerDownY);
        if (moveDist >= this.DRAG_THRESHOLD_PX) {
          clearTimeout(this.longPressTimer);
          this.longPressTimer = null;
        }
      }

      // If shift is held OR touch long-press is active OR selection box already
      // started, continue emitting selection box updates
      if (
        this.selectionBoxActive ||
        this.activeKeys.has(this.keybinds.boxSelectWarships) ||
        this.longPressActive
      ) {
        this.selectionBoxActive = true;
        this.eventBus.emit(
          new WarshipSelectionBoxUpdateEvent(
            this.lastPointerDownX,
            this.lastPointerDownY,
            event.clientX,
            event.clientY,
          ),
        );
      } else if (
        this.uiState.ghostStructure === UnitType.DefensePost &&
        !this.activeKeys.has(this.keybinds.boxSelectWarships)
      ) {
        // Hold left mouse + drag with a defense-post ghost active → draw a
        // line of defense posts instead of panning the camera.
        const dist =
          Math.abs(event.clientX - this.lastPointerDownX) +
          Math.abs(event.clientY - this.lastPointerDownY);
        if (this.defenseLineActive || dist >= this.DRAG_THRESHOLD_PX) {
          this.defenseLineActive = true;
          this.eventBus.emit(
            new DefensePostLineUpdateEvent(
              this.lastPointerDownX,
              this.lastPointerDownY,
              event.clientX,
              event.clientY,
            ),
          );
        }
      } else if (this.isCtrlHeld(event)) {
        // Ctrl + left-drag → draw an avoid-conquest selection rectangle
        // (exclude a region of the frontline from conquest).
        const dist =
          Math.abs(event.clientX - this.lastPointerDownX) +
          Math.abs(event.clientY - this.lastPointerDownY);
        if (this.avoidConquestBoxActive || dist >= this.DRAG_THRESHOLD_PX) {
          this.avoidConquestBoxActive = true;
          this.eventBus.emit(
            new AvoidConquestBoxUpdateEvent(
              this.lastPointerDownX,
              this.lastPointerDownY,
              event.clientX,
              event.clientY,
            ),
          );
        }
      } else {
        this.eventBus.emit(new DragEvent(deltaX, deltaY));
      }

      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;
    } else if (this.pointers.size === 2) {
      const currentPinchDistance = this.getPinchDistance();
      const pinchDelta = currentPinchDistance - this.lastPinchDistance;

      if (Math.abs(pinchDelta) > 1) {
        const zoomCenter = this.getPinchCenter();
        this.eventBus.emit(
          new ZoomEvent(zoomCenter.x, zoomCenter.y, -pinchDelta * 2),
        );
        this.lastPinchDistance = currentPinchDistance;
      }
    }
  }

  private onContextMenu(event: MouseEvent) {
    event.preventDefault();
    if (this.gameView.inSpawnPhase()) {
      return;
    }
    if (this.uiState.ghostStructure !== null) {
      this.setGhostStructure(null);
      return;
    }
    // While an avoid-conquest selection is being drawn, right-click (or
    // ctrl+click on macOS) cancels it instead of opening the context menu.
    if (this.avoidConquestBoxActive) {
      this.avoidConquestBoxActive = false;
      this.eventBus.emit(new AvoidConquestBoxCancelEvent());
      return;
    }
    // If a warship/boat is selected, right-click cancels the selection rather
    // than opening the context menu (#4692).
    if (this.unitSelectionActive) {
      this.eventBus.emit(new UnitSelectionEvent(null, false));
      return;
    }
    this.eventBus.emit(new ContextMenuEvent(event.clientX, event.clientY));
  }

  private setGhostStructure(ghostStructure: PlayerBuildableUnitType | null) {
    if (ghostStructure !== null) {
      // Choosing a buildable is a building selection, so drop any stale
      // warship/fleet selection. Deselecting a building must not clear units.
      this.eventBus.emit(new UnitSelectionEvent(null, false));
    }
    if (
      this.uiState.ghostStructure === ghostStructure &&
      ghostStructure !== null
    ) {
      this.uiState.upgradeMultiplier = 5;
    } else {
      this.uiState.upgradeMultiplier = 1;
      this.uiState.ghostStructure = ghostStructure;
    }
  }

  private cycleBuildSelection(capsLockActive: boolean): void {
    const selected = this.uiState.ghostStructure;
    if (selected === null) return;

    for (const [building, unit] of BUILD_KEY_ROW_PAIRS) {
      if (capsLockActive && selected === building) {
        this.setGhostStructure(unit);
        return;
      }
      if (!capsLockActive && selected === unit) {
        this.setGhostStructure(building);
        return;
      }
    }
  }

  /**
   * Parses keybind modifier prefixes.
   * e.g. "CapsLock+Digit1" → { capsLock: true, code: "Digit1" }
   *      "Shift+KeyB"      → { shift: true, code: "KeyB" }
   */
  private parseKeybind(value: string): {
    shift: boolean;
    capsLock: boolean;
    code: string;
  } {
    let code = value ?? "";
    let shift = false;
    let capsLock = false;
    let foundModifier = true;
    while (foundModifier) {
      foundModifier = false;
      if (code.startsWith("Shift+")) {
        shift = true;
        code = code.slice(6);
        foundModifier = true;
      } else if (code.startsWith("CapsLock+")) {
        capsLock = true;
        code = code.slice(9);
        foundModifier = true;
      }
    }
    return { shift, capsLock, code };
  }

  /**
   * Returns true if the keyboard event matches the given keybind value,
   * including optional Shift+ and CapsLock+ prefixes. An explicit CapsLock+
   * prefix requires Caps Lock to be active; other bindings ignore its state.
   */
  private keybindMatchesEvent(
    e: {
      shiftKey: boolean;
      code: string;
      getModifierState?: (keyArg: string) => boolean;
    },
    keybindValue: string,
  ): boolean {
    const parsed = this.parseKeybind(keybindValue);
    return (
      e.code === parsed.code &&
      e.shiftKey === parsed.shift &&
      (!parsed.capsLock || (e.getModifierState?.("CapsLock") ?? false))
    );
  }

  private keybindMatchesBuildEvent(
    e: {
      shiftKey: boolean;
      code: string;
      getModifierState?: (keyArg: string) => boolean;
    },
    keybindValue: string,
  ): boolean {
    return (
      this.keybindMatchesExactBuildEvent(e, keybindValue) ||
      this.buildKeybindMatchesDigit(
        e.code,
        e.shiftKey,
        e.getModifierState?.("CapsLock") ?? false,
        keybindValue,
      )
    );
  }

  private keybindMatchesExactBuildEvent(
    e: {
      shiftKey: boolean;
      code: string;
      getModifierState?: (keyArg: string) => boolean;
    },
    keybindValue: string,
  ): boolean {
    const parsed = this.parseKeybind(keybindValue);
    return (
      e.code === parsed.code &&
      e.shiftKey === parsed.shift &&
      (e.getModifierState?.("CapsLock") ?? false) === parsed.capsLock
    );
  }

  /**
   * Extracts the digit character from KeyboardEvent.code.
   * Codes look like "Digit0".."Digit9" (6 chars, digit at index 5) and
   * "Numpad0".."Numpad9" (7 chars, digit at index 6). Returns null if not a digit key.
   */
  private digitFromKeyCode(code: string): string | null {
    if (
      code?.length === 6 &&
      code.startsWith("Digit") &&
      /^[0-9]$/.test(code[5])
    )
      return code[5];
    if (
      code?.length === 7 &&
      code.startsWith("Numpad") &&
      /^[0-9]$/.test(code[6])
    )
      return code[6];
    return null;
  }

  /** Digit/Numpad alias match: used only when no exact match was found. */
  private buildKeybindMatchesDigit(
    code: string,
    shiftKey: boolean,
    capsLock: boolean,
    keybindValue: string,
  ): boolean {
    const parsed = this.parseKeybind(keybindValue);
    if (shiftKey !== parsed.shift || capsLock !== parsed.capsLock) return false;
    const digit = this.digitFromKeyCode(code);
    const bindDigit = this.digitFromKeyCode(parsed.code);
    return digit !== null && bindDigit !== null && digit === bindDigit;
  }

  /**
   * Add a keybind that activates on one press
   * @param keybind The keybind that is being activated
   * @param event The code to be exectued when this keybind is pressed
   * @param conditions Optional conditions that can be added, they get the keyboard up event passed to them
   */
  private addKeybindAndEvent(
    keybind: string,
    event: (type: KeyboardEvent) => any,
    ...conditions: ((type: KeyboardEvent) => any)[]
  ) {
    const entry: KeybindEntry = {
      handler: event,
      conditions,
    };
    this.keybindAndEvent.push([keybind, entry]);
  }

  /**
   * Resolves a keyup code to a build action: exact code match first, then digit/Numpad alias.
   * Returns the UnitType to set as ghost, or null if no build keybind matched.
   */
  private resolveBuildKeybind(
    code: string,
    shiftKey: boolean,
    capsLock: boolean,
  ): PlayerBuildableUnitType | null {
    const buildKeybinds: ReadonlyArray<{
      key: string;
      type: PlayerBuildableUnitType;
    }> = [
      { key: "buildCity", type: UnitType.City },
      { key: "buildFactory", type: UnitType.Factory },
      { key: "buildPort", type: UnitType.Port },
      { key: "buildDefensePost", type: UnitType.DefensePost },
      { key: "buildMissileSilo", type: UnitType.MissileSilo },
      { key: "buildSamLauncher", type: UnitType.SAMLauncher },
      { key: "buildTollhouse", type: UnitType.Tollhouse },
      { key: "buildRailroadCenter", type: UnitType.RailroadCenter },
      { key: "buildAtomBomb", type: UnitType.AtomBomb },
      { key: "buildHydrogenBomb", type: UnitType.HydrogenBomb },
      { key: "buildWarship", type: UnitType.Warship },
      { key: "BuildMissileCarrier", type: UnitType.MissileShip },
      { key: "BuildAACarrier", type: UnitType.MissileDefenseShip },
      { key: "BuildHangar", type: UnitType.HangarShip },
      { key: "buildMIRV", type: UnitType.MIRV },
    ];
    for (const { key, type } of buildKeybinds) {
      if (
        this.keybindMatchesExactBuildEvent(
          { code, shiftKey, getModifierState: () => capsLock },
          this.keybinds[key],
        )
      )
        return type;
    }
    for (const { key, type } of buildKeybinds) {
      if (
        this.buildKeybindMatchesDigit(
          code,
          shiftKey,
          capsLock,
          this.keybinds[key],
        )
      )
        return type;
    }
    return null;
  }

  private canUseBuildKeybinds(): boolean {
    const myPlayer = this.gameView.myPlayer?.();
    return !this.gameView.inSpawnPhase() && myPlayer?.isAlive() === true;
  }

  /**
   * Whether a control modifier is currently held. The pointer event's
   * `ctrlKey` is authoritative; `activeKeys` is a fallback for the rare case
   * the keydown was swallowed (e.g. ctrl+wheel browser zoom).
   */
  private isCtrlHeld(e: { ctrlKey: boolean }): boolean {
    return (
      e.ctrlKey ||
      this.activeKeys.has("ControlLeft") ||
      this.activeKeys.has("ControlRight")
    );
  }

  private getPinchDistance(): number {
    const pointerEvents = Array.from(this.pointers.values());
    const dx = pointerEvents[0].clientX - pointerEvents[1].clientX;
    const dy = pointerEvents[0].clientY - pointerEvents[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private getPinchCenter(): { x: number; y: number } {
    const pointerEvents = Array.from(this.pointers.values());
    return {
      x: (pointerEvents[0].clientX + pointerEvents[1].clientX) / 2,
      y: (pointerEvents[0].clientY + pointerEvents[1].clientY) / 2,
    };
  }

  private isTextInputTarget(target: EventTarget | null): boolean {
    const element = target as HTMLElement | null;
    if (!element) return false;
    if (element.tagName === "TEXTAREA" || element.isContentEditable) {
      return true;
    }
    if (element.tagName === "INPUT") {
      const input = element as HTMLInputElement;
      if (input.type === "range") {
        return false;
      }
      return true;
    }
    return false;
  }

  destroy() {
    if (this.moveInterval !== null) {
      clearInterval(this.moveInterval);
    }
    this.activeKeys.clear();
    this.lastGestureScale = null;
    this.keybindAndEvent = [];
  }
}
