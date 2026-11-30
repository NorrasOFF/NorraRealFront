import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The modal's local-auth screens only render when the bootstrap config says
// this deployment uses self-hosted accounts.
vi.mock("../../src/client/Api", () => ({
  getUserMe: vi.fn(async () => false as const),
  invalidateUserMe: vi.fn(),
  fetchPlayerById: vi.fn(async () => null),
  setMarketingConsent: vi.fn(async () => true),
  getApiBase: vi.fn(() => ""),
}));

const localAuthMocks = vi.hoisted(() => ({
  localLogin: vi.fn(),
  localRegister: vi.fn(),
  localResetPassword: vi.fn(),
}));
const { localLogin } = localAuthMocks;

vi.mock("../../src/client/Auth", () => ({
  discordLogin: vi.fn(),
  googleLogin: vi.fn(),
  linkGoogle: vi.fn(async () => true),
  localChangePassword: vi.fn(),
  localGenerateRecoveryCode: vi.fn(),
  localLogin: (...args: unknown[]) => localAuthMocks.localLogin(...args),
  localRecoveryCodeEnabled: vi.fn(async () => true),
  localRegister: (...args: unknown[]) => localAuthMocks.localRegister(...args),
  localResetPassword: (...args: unknown[]) =>
    localAuthMocks.localResetPassword(...args),
  logOut: vi.fn(async () => true),
  reauthAfterCrazyGamesChange: vi.fn(async () => false),
  sendMagicLink: vi.fn(async () => true),
  getAuthHeader: vi.fn(async () => "Bearer test-token"),
}));

vi.mock("../../src/client/Utils", () => ({
  translateText: vi.fn((key: string) => key),
  showToast: vi.fn(),
  getDiscordAvatarUrl: vi.fn(() => null),
  copyToClipboard: vi.fn(),
  renderNumber: vi.fn((n: number) => String(n)),
  getMapName: vi.fn((m: string) => m),
  renderDuration: vi.fn(() => ""),
}));

vi.mock("../../src/client/CrazyGamesSDK", () => ({
  crazyGamesSDK: {
    isOnCrazyGames: vi.fn(() => false),
    getUserProfile: vi.fn(async () => null),
    showAuthPrompt: vi.fn(async () => null),
    isAvailable: false,
  },
}));

vi.mock("../../src/client/Cosmetics", () => ({
  fetchCosmetics: vi.fn(async () => null),
  translateCosmetic: vi.fn((v: unknown) => v),
}));

vi.stubGlobal("localStorage", {
  getItem: vi.fn(() => null),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
});

import { AccountModal } from "../../src/client/AccountModal";

async function settle(modal: AccountModal): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await modal.updateComplete;
}

function buttonByText(
  modal: AccountModal,
  text: string,
): HTMLButtonElement | undefined {
  return Array.from(modal.querySelectorAll("button")).find((button) =>
    button.textContent?.includes(text),
  );
}

async function typeInto(
  modal: AccountModal,
  placeholder: string,
  value: string,
): Promise<void> {
  const input = modal.querySelector<HTMLInputElement>(
    `input[placeholder="${placeholder}"]`,
  );
  if (!input) throw new Error(`missing input ${placeholder}`);
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await modal.updateComplete;
}

describe("AccountModal — club membership gate", () => {
  let modal: AccountModal;

  beforeEach(async () => {
    (window as unknown as { BOOTSTRAP_CONFIG: unknown }).BOOTSTRAP_CONFIG = {
      localAuth: true,
    };
    if (!customElements.get("account-modal")) {
      customElements.define("account-modal", AccountModal);
    }
    modal = document.createElement("account-modal") as AccountModal;
    modal.setAttribute("inline", "");
    document.body.appendChild(modal);
    await modal.updateComplete;
  });

  afterEach(() => {
    document.body.removeChild(modal);
    vi.clearAllMocks();
    delete (window as { BOOTSTRAP_CONFIG?: unknown }).BOOTSTRAP_CONFIG;
  });

  it("sends the address and shows the membership form on a non-member", async () => {
    localLogin.mockResolvedValue({
      ok: false,
      code: "club_membership_required",
      formUrl: "https://forms.example/join",
    });
    modal.open();
    await settle(modal);

    await typeInto(modal, "account_modal.local_username_placeholder", "Alice");
    await typeInto(
      modal,
      "account_modal.local_email_placeholder",
      "alice@example.com",
    );
    await typeInto(
      modal,
      "account_modal.local_password_placeholder",
      "correct horse",
    );
    buttonByText(modal, "main.sign_in")!.click();
    await settle(modal);

    expect(localLogin).toHaveBeenCalledWith(
      "Alice",
      "correct horse",
      "alice@example.com",
    );
    expect(modal.textContent).toContain(
      "account_modal.local_club_membership_required",
    );
    const link = modal.querySelector<HTMLAnchorElement>(
      'a[href="https://forms.example/join"]',
    );
    expect(link?.textContent).toContain("account_modal.local_club_join");
    expect(link?.target).toBe("_blank");
  });

  it("shows the unavailable message without a form link", async () => {
    localLogin.mockResolvedValue({
      ok: false,
      code: "club_roster_unavailable",
    });
    modal.open();
    await settle(modal);

    await typeInto(modal, "account_modal.local_username_placeholder", "Alice");
    await typeInto(
      modal,
      "account_modal.local_password_placeholder",
      "correct horse",
    );
    buttonByText(modal, "main.sign_in")!.click();
    await settle(modal);

    expect(modal.textContent).toContain(
      "account_modal.local_club_roster_unavailable",
    );
    expect(modal.querySelector("a[href]")).toBeNull();
  });
});
