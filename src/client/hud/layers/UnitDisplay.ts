import { html, LitElement } from "lit";
import { customElement, state } from "lit/decorators.js";
import { EventBus } from "../../../core/EventBus";
import {
  BuildableUnit,
  BuildMenus,
  Gold,
  PlayerBuildableUnitType,
  UnitType,
} from "../../../core/game/Game";
import { UserSettings } from "../../../core/game/UserSettings";
import { Controller } from "../../Controller";
import {
  BeginBuildDragEvent,
  ToggleStructureEvent,
  UnitSelectionEvent,
} from "../../InputHandler";
import { UIState } from "../../UIState";
import { renderNumber, translateText } from "../../Utils";
import { GameView } from "../../view";
import {
  aacCarrierIcon,
  atomBombIcon,
  cityIcon,
  defensePostIcon,
  factoryIcon,
  goldCoinIcon,
  hangarShipIcon,
  hydrogenBombIcon,
  mirvIcon,
  missileCarrierIcon,
  missileSiloIcon,
  portIcon,
  railroadCenterIcon,
  samLauncherIcon,
  tollhouseIcon,
  warshipIcon,
} from "../HotbarIcons";
import { TutorialHighlight, TutorialHighlightEvent } from "../Tutorial";

@customElement("unit-display")
export class UnitDisplay extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;
  public uiState: UIState;
  private playerBuildables: BuildableUnit[] | null = null;
  private keybinds: Record<string, { value: string; key: string }> = {};
  private _cities = 0;
  private _warships = 0;
  private _factories = 0;
  private _missileSilo = 0;
  private _port = 0;
  private _defensePost = 0;
  private _samLauncher = 0;
  private _missileShips = 0;
  private _missileDefenseShips = 0;
  private _hangarShips = 0;
  private _tollhouses = 0;
  private _railroadCenters = 0;
  private allDisabled = false;
  private _hoveredUnit: PlayerBuildableUnitType | null = null;
  @state()
  private _capsLockActive = false;

  private tutorialHighlight: PlayerBuildableUnitType | null = null;

  private updateCapsLockState = (event: KeyboardEvent) => {
    const modifierState = event.getModifierState("CapsLock");
    if (event.code === "CapsLock") {
      if (event.type !== "keydown" || event.repeat) return;
      this._capsLockActive =
        modifierState === this._capsLockActive
          ? !this._capsLockActive
          : modifierState;
      return;
    }
    const active = modifierState;
    if (this._capsLockActive !== active) {
      this._capsLockActive = active;
    }
  };

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("keydown", this.updateCapsLockState, true);
    window.addEventListener("keyup", this.updateCapsLockState, true);
  }

  disconnectedCallback() {
    window.removeEventListener("keydown", this.updateCapsLockState, true);
    window.removeEventListener("keyup", this.updateCapsLockState, true);
    super.disconnectedCallback();
  }

  init() {
    const config = this.game.config();
    const userSettings = new UserSettings();

    this.keybinds = userSettings.parsedUserKeybinds();

    this.allDisabled = BuildMenus.types.every((u) => config.isUnitDisabled(u));

    const highlightUnits: Partial<
      Record<TutorialHighlight, PlayerBuildableUnitType>
    > = {
      city: UnitType.City,
      port: UnitType.Port,
      defense_post: UnitType.DefensePost,
      factory: UnitType.Factory,
      warship: UnitType.Warship,
      silo: UnitType.MissileSilo,
      atom: UnitType.AtomBomb,
      hydrogen: UnitType.HydrogenBomb,
      mirv: UnitType.MIRV,
      sam: UnitType.SAMLauncher,
      tollhouse: UnitType.Tollhouse,
      railroad_center: UnitType.RailroadCenter,
    };
    this.eventBus.on(TutorialHighlightEvent, (e) => {
      this.tutorialHighlight = (e.target && highlightUnits[e.target]) ?? null;
      this.requestUpdate();
    });
    this.requestUpdate();
  }

  private cost(item: UnitType): Gold {
    for (const bu of this.playerBuildables ?? []) {
      if (bu.type === item) {
        return bu.cost;
      }
    }
    return 0n;
  }

  private railroadCenterLevels(): number {
    return (this.game?.myPlayer()?.units(UnitType.RailroadCenter) ?? []).reduce(
      (total, unit) => total + (unit.isUnderConstruction() ? 1 : unit.level()),
      0,
    );
  }

  private canBuild(item: UnitType): boolean {
    if (this.game?.config().isUnitDisabled(item)) return false;
    const player = this.game?.myPlayer();
    switch (item) {
      case UnitType.AtomBomb:
      case UnitType.HydrogenBomb:
      case UnitType.MIRV:
        return (
          this.cost(item) <= (player?.gold() ?? 0n) &&
          ((player?.units(UnitType.MissileSilo).length ?? 0) > 0 ||
            (player?.units(UnitType.MissileShip).length ?? 0) > 0)
        );
      case UnitType.Warship:
      case UnitType.MissileShip:
      case UnitType.MissileDefenseShip:
      case UnitType.HangarShip:
        return (
          this.cost(item) <= (player?.gold() ?? 0n) &&
          (player?.units(UnitType.Port).length ?? 0) > 0
        );
      case UnitType.RailroadCenter:
        return (
          this.cost(item) <= (player?.gold() ?? 0n) &&
          this.railroadCenterLevels() <
            this.game.config().railroadCenterMaxTotalLevels()
        );
      default:
        return this.cost(item) <= (player?.gold() ?? 0n);
    }
  }

  tick() {
    const player = this.game?.myPlayer();
    if (!player) return;
    player.buildables(undefined, BuildMenus.types).then((buildables) => {
      this.playerBuildables = buildables;
    });
    this._cities = player.totalUnitLevels(UnitType.City);
    this._missileSilo = player.totalUnitLevels(UnitType.MissileSilo);
    this._port = player.totalUnitLevels(UnitType.Port);
    this._defensePost = player.totalUnitLevels(UnitType.DefensePost);
    this._samLauncher = player.totalUnitLevels(UnitType.SAMLauncher);
    this._factories = player.totalUnitLevels(UnitType.Factory);
    this._warships = player.totalUnitLevels(UnitType.Warship);
    this._missileShips = player.totalUnitLevels(UnitType.MissileShip);
    this._missileDefenseShips = player.totalUnitLevels(
      UnitType.MissileDefenseShip,
    );
    this._hangarShips = player.totalUnitLevels(UnitType.HangarShip);
    this._tollhouses = player.totalUnitLevels(UnitType.Tollhouse);
    this._railroadCenters = this.railroadCenterLevels();
    this.requestUpdate();
  }

  render() {
    const myPlayer = this.game?.myPlayer();
    if (
      !this.game ||
      !myPlayer ||
      this.game.inSpawnPhase() ||
      !myPlayer.isAlive()
    ) {
      return null;
    }
    if (this.allDisabled) {
      return null;
    }

    return html`
      <div class="border-t border-white/10 p-1 w-fit max-w-full">
        <div class="flex flex-col items-start gap-1 w-fit max-w-full">
          <div
            class="flex items-center gap-1 rounded-sm ${this._capsLockActive
              ? ""
              : "bg-white/5 ring-1 ring-white/20"}"
          >
            <span
              class="w-12 shrink-0 text-[8px] uppercase tracking-wide text-cyan-200/90"
              >${this._capsLockActive
                ? ""
                : translateText("unit_display.buildings")}</span
            >
            <div class="flex items-center gap-0.5">
              ${this.renderUnitItem(
                cityIcon,
                this._cities,
                UnitType.City,
                "city",
                this.keybinds["buildCity"]?.key ?? "1",
              )}
              ${this.renderUnitItem(
                factoryIcon,
                this._factories,
                UnitType.Factory,
                "factory",
                this.keybinds["buildFactory"]?.key ?? "2",
              )}
              ${this.renderUnitItem(
                portIcon,
                this._port,
                UnitType.Port,
                "port",
                this.keybinds["buildPort"]?.key ?? "3",
              )}
              ${this.renderUnitItem(
                defensePostIcon,
                this._defensePost,
                UnitType.DefensePost,
                "defense_post",
                this.keybinds["buildDefensePost"]?.key ?? "4",
              )}
              ${this.renderUnitItem(
                missileSiloIcon,
                this._missileSilo,
                UnitType.MissileSilo,
                "missile_silo",
                this.keybinds["buildMissileSilo"]?.key ?? "5",
              )}
              ${this.renderUnitItem(
                samLauncherIcon,
                this._samLauncher,
                UnitType.SAMLauncher,
                "sam_launcher",
                this.keybinds["buildSamLauncher"]?.key ?? "6",
              )}
              ${this.renderUnitItem(
                tollhouseIcon,
                this._tollhouses,
                UnitType.Tollhouse,
                "tollhouse",
                this.keybinds["buildTollhouse"]?.key ?? "7",
              )}
              ${this.renderUnitItem(
                railroadCenterIcon,
                this._railroadCenters,
                UnitType.RailroadCenter,
                "railroad_center",
                this.keybinds["buildRailroadCenter"]?.key ?? "8",
              )}
            </div>
          </div>
          <div
            class="flex items-center gap-1 rounded-sm ${this._capsLockActive
              ? "bg-white/5 ring-1 ring-white/20"
              : ""}"
          >
            <span
              class="w-12 shrink-0 text-[8px] uppercase tracking-wide text-cyan-200/90"
              >${this._capsLockActive
                ? translateText("unit_display.units_active")
                : ""}</span
            >
            <div class="flex items-center gap-0.5">
              ${this.renderUnitItem(
                warshipIcon,
                this._warships,
                UnitType.Warship,
                "warship",
                this.keybinds["buildWarship"]?.key ?? "CapsLock+1",
              )}
              ${this.renderUnitItem(
                missileCarrierIcon,
                this._missileShips,
                UnitType.MissileShip,
                "missile_ship",
                this.keybinds["BuildMissileCarrier"]?.key ?? "CapsLock+2",
              )}
              ${this.renderUnitItem(
                aacCarrierIcon,
                this._missileDefenseShips,
                UnitType.MissileDefenseShip,
                "missile_defense_ship",
                this.keybinds["BuildAACarrier"]?.key ?? "CapsLock+3",
              )}
              ${this.renderUnitItem(
                hangarShipIcon,
                this._hangarShips,
                UnitType.HangarShip,
                "hangar_ship",
                this.keybinds["BuildHangar"]?.key ?? "CapsLock+4",
              )}
              ${this.renderUnitItem(
                atomBombIcon,
                null,
                UnitType.AtomBomb,
                "atom_bomb",
                this.keybinds["buildAtomBomb"]?.key ?? "CapsLock+5",
              )}
              ${this.renderUnitItem(
                hydrogenBombIcon,
                null,
                UnitType.HydrogenBomb,
                "hydrogen_bomb",
                this.keybinds["buildHydrogenBomb"]?.key ?? "CapsLock+6",
              )}
              ${this.renderUnitItem(
                mirvIcon,
                null,
                UnitType.MIRV,
                "mirv",
                this.keybinds["buildMIRV"]?.key ?? "CapsLock+7",
              )}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderUnitItem(
    icon: string,
    number: number | null,
    unitType: PlayerBuildableUnitType,
    structureKey: string,
    hotkey: string,
  ) {
    if (this.game.config().isUnitDisabled(unitType)) {
      return html``;
    }
    const selected = this.uiState.ghostStructure === unitType;
    const hovered = this._hoveredUnit === unitType;
    const displayHotkey = hotkey
      .replace(/^CapsLock\+/i, "")
      .replace("Digit", "")
      .replace("Key", "")
      .toUpperCase();

    return html`
      <div
        class="flex flex-col items-center relative"
        @mouseenter=${() => {
          this._hoveredUnit = unitType;
          this.requestUpdate();
        }}
        @mouseleave=${() => {
          this._hoveredUnit = null;
          this.requestUpdate();
        }}
      >
        ${hovered
          ? html`
              <div
                class="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 text-gray-200 text-center w-max text-xs bg-gray-800/90 backdrop-blur-xs rounded-sm p-1 z-[100] shadow-lg pointer-events-none"
              >
                <div class="font-bold text-sm mb-1">
                  ${translateText(
                    "unit_type." + structureKey,
                  )}${` [${displayHotkey}]`}
                </div>
                <div class="p-2">
                  ${translateText("build_menu.desc." + structureKey)}
                </div>
                ${unitType === UnitType.Warship
                  ? html`<div
                      class="mt-1 px-2 py-1 text-[10px] text-cyan-300 border-t border-white/10"
                    >
                      ⇧ ${translateText("build_menu.warship_shift_hint")}
                    </div>`
                  : null}
                <div class="flex items-center justify-center gap-1">
                  <img src=${goldCoinIcon} width="13" height="13" />
                  <span class="text-yellow-300"
                    >${renderNumber(this.cost(unitType))}</span
                  >
                </div>
              </div>
            `
          : null}
        <div
          class="${this.canBuild(unitType)
            ? ""
            : "opacity-40"} border border-slate-500 rounded-sm px-0.5 pb-0.5 flex items-center gap-0.5 cursor-pointer
             ${selected ? "hover:bg-gray-400/10" : "hover:bg-gray-800"}
             rounded-sm text-white ${selected ? "bg-slate-400/20" : ""}
             ${this.tutorialHighlight === unitType ? "tutorial-highlight" : ""}"
          @click=${() => {
            if (selected) {
              this.uiState.ghostStructure = null;
            } else if (this.canBuild(unitType)) {
              // Selecting a different buildable starts at x1; a bulk amount
              // armed by double-tapping a hotkey must not leak across types
              // (it would otherwise silently bulk-build warships after, e.g.,
              // arming a x5 city upgrade).
              this.uiState.upgradeMultiplier = 1;
              this.uiState.ghostStructure = unitType;
              // Picking a hotbar building clears any stale unit selection.
              this.eventBus.emit(new UnitSelectionEvent(null, false));
            }
            this.requestUpdate();
          }}
          @pointerdown=${(e: PointerEvent) => {
            // A press on an already-selected build icon begins a map build drag
            // (e.g. drag a line to upgrade defense posts) rather than a native
            // image drag, which the browser shows as a "no-drop" stop sign.
            if (selected) {
              this.eventBus?.emit(
                new BeginBuildDragEvent(e.clientX, e.clientY, unitType),
              );
            }
          }}
          @dragstart=${(e: DragEvent) => e.preventDefault()}
          @mouseenter=${() => {
            switch (unitType) {
              case UnitType.AtomBomb:
              case UnitType.HydrogenBomb:
                this.eventBus?.emit(
                  new ToggleStructureEvent([
                    UnitType.MissileSilo,
                    UnitType.SAMLauncher,
                  ]),
                );
                break;
              case UnitType.Warship:
              case UnitType.HangarShip:
                this.eventBus?.emit(new ToggleStructureEvent([UnitType.Port]));
                break;
              default:
                this.eventBus?.emit(new ToggleStructureEvent([unitType]));
            }
          }}
          @mouseleave=${() =>
            this.eventBus?.emit(new ToggleStructureEvent(null))}
        >
          ${html`<div class="ml-0.5 text-[10px] relative -top-1 text-gray-400">
            ${displayHotkey}
          </div>`}
          <div class="flex items-center gap-0.5 pt-0.5">
            <div class="relative flex items-center justify-center">
              <img
                src=${icon}
                alt=${structureKey}
                class="align-middle size-5"
                draggable="false"
              />
              ${unitType === UnitType.RailroadCenter
                ? html`<span
                    class="absolute bottom-0 left-1/2 -translate-x-1/2 rounded-sm border border-slate-500 bg-gray-900/90 px-0.5 text-[8px] leading-none text-white"
                    translate="no"
                    >${number ?? 0}/${this.game
                      .config()
                      .railroadCenterMaxTotalLevels()}</span
                  >`
                : null}
            </div>
            ${number !== null && unitType !== UnitType.RailroadCenter
              ? html`<span class="shrink-0 whitespace-nowrap text-xs"
                  >${renderNumber(number)}</span
                >`
              : null}
          </div>
        </div>
      </div>
    `;
  }
}
