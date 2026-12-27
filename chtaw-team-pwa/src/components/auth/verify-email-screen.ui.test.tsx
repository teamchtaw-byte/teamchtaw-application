import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VerifyEmailScreen } from "./verify-email-screen";
import { ApiError } from "@/services/api-client";
import { usePreferences } from "@/stores/preferences";

const mocks = vi.hoisted(() => ({
  send: vi.fn(), verify: vi.fn(), replace: vi.fn(), restore: vi.fn(), logout: vi.fn(),
  state: { session: { userId: "student" } as { userId: string } | null, users: [] as Array<Record<string, unknown>> },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("@/services/firebase", () => ({ firebaseEnabled: true }));
vi.mock("@/services/email-verification.service", () => ({
  CODE_LENGTH: 6, emailVerificationService: { send: mocks.send, verify: mocks.verify },
}));
vi.mock("@/stores/community", () => ({
  useCommunity: Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => ({ ...mocks.state, restore: mocks.restore, logout: mocks.logout }) },
  ),
}));

const unverified = { id: "student", email: "nadia@example.test", role: "USER", status: "PENDING", emailVerified: false };
const verified = { ...unverified, emailVerified: true };
const field = () => screen.getByLabelText(/Code de vérification|Verification code/) as HTMLInputElement;
const submit = () => screen.getByRole("button", { name: /Vérifier mon adresse|Verify my email/ }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.session = { userId: "student" };
  mocks.state.users = [unverified];
  mocks.send.mockResolvedValue({ sent: true, retryAfter: 60 });
  mocks.verify.mockResolvedValue({ verified: true });
  mocks.restore.mockImplementation(async () => { mocks.state.users = [verified]; });
  mocks.logout.mockResolvedValue(undefined);
  usePreferences.setState({ language: "fr" });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Écran de vérification par code", () => {
  it("envoie un code dès l'ouverture et affiche l'adresse, sans aucun lien", async () => {
    render(<VerifyEmailScreen />);
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    expect(screen.getByText("nadia@example.test")).toBeTruthy();
    expect(await screen.findByText("Code envoyé. Pensez à vérifier vos indésirables.")).toBeTruthy();
    expect(screen.queryByText(/lien de confirmation|J'ai confirmé/)).toBeNull();
  });

  it("n'accepte que 6 chiffres et n'active le bouton qu'une fois le code complet", async () => {
    render(<VerifyEmailScreen />);
    await waitFor(() => expect(mocks.send).toHaveBeenCalled());
    expect(submit().disabled).toBe(true);
    fireEvent.change(field(), { target: { value: "12ab34-5 678" } });
    expect(field().value).toBe("123456");
    expect(submit().disabled).toBe(false);
    fireEvent.change(field(), { target: { value: "123" } });
    expect(submit().disabled).toBe(true);
  });

  it("vérifie le code, recharge le compte puis ouvre l'espace en attente d'approbation", async () => {
    render(<VerifyEmailScreen />);
    await waitFor(() => expect(mocks.send).toHaveBeenCalled());
    fireEvent.change(field(), { target: { value: "123456" } });
    fireEvent.click(submit());
    await waitFor(() => expect(mocks.verify).toHaveBeenCalledWith("123456"));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/pending-approval"));
    expect(mocks.restore).toHaveBeenCalled();
  });

  it("affiche le message du serveur pour un code incorrect et vide le champ", async () => {
    mocks.verify.mockRejectedValue(new ApiError(400, "Code incorrect. Vérifiez-le et réessayez."));
    render(<VerifyEmailScreen />);
    await waitFor(() => expect(mocks.send).toHaveBeenCalled());
    fireEvent.change(field(), { target: { value: "000000" } });
    fireEvent.click(submit());
    expect(await screen.findByText("Code incorrect. Vérifiez-le et réessayez.")).toBeTruthy();
    expect(field().value).toBe("");
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("propose un renvoi seulement après le délai de 60 secondes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<VerifyEmailScreen />);
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    const resend = () => screen.getByRole("button", { name: /Nouvel envoi dans|Renvoyer le code/ }) as HTMLButtonElement;
    await waitFor(() => expect(resend().disabled).toBe(true));
    expect(resend().textContent).toMatch(/Nouvel envoi dans \d+ s/);
    await act(async () => { await vi.advanceTimersByTimeAsync(61000); });
    expect(resend().disabled).toBe(false);
    expect(resend().textContent).toBe("Renvoyer le code");
    fireEvent.click(resend());
    await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
  });

  it("indique qu'un code vient déjà de partir quand le serveur évite un doublon", async () => {
    mocks.send.mockResolvedValue({ sent: false, retryAfter: 42 });
    render(<VerifyEmailScreen />);
    expect(await screen.findByText("Un code vient d'être envoyé. Patientez avant d'en demander un nouveau.")).toBeTruthy();
  });

  it("invite à se reconnecter quand la session a expiré", async () => {
    mocks.verify.mockRejectedValue(new ApiError(401, "Session révoquée."));
    render(<VerifyEmailScreen />);
    await waitFor(() => expect(mocks.send).toHaveBeenCalled());
    fireEvent.change(field(), { target: { value: "123456" } });
    fireEvent.click(submit());
    expect(await screen.findByText("Votre session a expiré. Reconnectez-vous pour reprendre la vérification.")).toBeTruthy();
  });

  it("sans session, propose de se reconnecter et n'envoie rien", async () => {
    mocks.state.session = null; mocks.state.users = [];
    render(<VerifyEmailScreen />);
    expect(screen.getByRole("link", { name: /Se reconnecter/ })).toBeTruthy();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("redirige sans rien envoyer si l'adresse est déjà vérifiée", async () => {
    mocks.state.users = [verified];
    render(<VerifyEmailScreen />);
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/pending-approval"));
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("s'affiche en anglais", async () => {
    usePreferences.setState({ language: "en" });
    render(<VerifyEmailScreen />);
    await waitFor(() => expect(mocks.send).toHaveBeenCalled());
    expect(screen.getByText("We've emailed you a 6-digit code. Enter it below.")).toBeTruthy();
    expect(screen.getByLabelText("Verification code")).toBeTruthy();
    expect(await screen.findByText("Code sent. Remember to check your spam folder.")).toBeTruthy();
  });
});
