import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MembersPanel } from "./requests-panel";
import { MemberDetail } from "./member-detail";
import { api } from "@/services/api-client";
import { InstallPWAButton } from "@/components/pwa/InstallPWAButton";
import { UserMenu } from "@/components/user-menu";
import { useCommunity } from "@/stores/community";
import { usersService } from "@/services/users.service";
import type { User } from "@/types";
vi.mock("./use-members-page", async () => ({ useMembersPage: (await import("../../../test/fixtures/members-page")).useMembersPageFixture }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
const originalBan = useCommunity.getState().ban;
const members: User[] = [
  { id: "admin", firstName: "Admin", lastName: "Team", email: "admin@test.invalid", role: "ADMIN", status: "APPROVED", joinedAt: "2026-11-01T10:00:00Z", bio: "" },
  { id: "pending", firstName: "Nadia", lastName: "Team", email: "nadia@test.invalid", role: "USER", status: "PENDING", joinedAt: "2026-11-02T10:00:00Z", bio: "" },
  { id: "approved", firstName: "Amine", lastName: "Team", email: "amine@test.invalid", role: "USER", status: "APPROVED", joinedAt: "2026-11-03T10:00:00Z", bio: "" },
  { id: "rejected", firstName: "Sami", lastName: "Team", email: "sami@test.invalid", role: "USER", status: "REJECTED", joinedAt: "2026-11-04T10:00:00Z", bio: "" },
];
beforeEach(() => {
  useCommunity.setState({ ban: originalBan });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  useCommunity.getState().clear();
  useCommunity.setState({ session: { userId: "admin", mode: "real" }, users: members, groups: [{ id: "private", name: "Entraînement", description: "", color: "#ffffff", isGeneral: false, memberIds: ["admin", "approved"] }] });
  vi.spyOn(usersService, "decisions").mockResolvedValue([]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const session = { pollId: "poll", optionId: "slot", title: "Entraînement du samedi", group: "Entraînement", label: "17h", startsAt: "2026-11-07T16:00:00Z", attendance: "NON_VERIFIE", version: 0, canMark: true, payment: "UNPAID" };
// La fiche lit /admin/members/:id ; les autres appels (changement de statut) sont notés.
function openFile(id: string, sessions: unknown[] = []) {
  const request = vi.spyOn(api, "request").mockImplementation((async (path: string) => path === `/admin/members/${id}`
    ? { user: { ...members.find((user) => user.id === id)!, phone: "+21620000000" }, sessions, totals: { paid: 0, unpaid: sessions.length, due: 0 } }
    : {}) as typeof api.request);
  render(<MemberDetail id={id} />);
  return request;
}

describe("Gestion unique des membres", () => {
  it("affiche une ligne par personne avec un bouton Détails et filtre sans changer de page", () => {
    render(<MembersPanel />);
    const details = () => screen.getAllByRole("link", { name: /^Détails de / });
    expect(screen.getByRole("heading", { name: "Gestion des membres" })).toBeTruthy();
    expect(details()).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Détails de Amine Team" }).getAttribute("href")).toBe("/admin/users/approved");
    expect(screen.queryByRole("button", { name: "Bannir" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /En attente/ }));
    expect(details()).toHaveLength(1);
    expect(screen.getByText("Nadia Team")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Tous les membres/ }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "amine" } });
    expect(details()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expect(details()).toHaveLength(3);
  });
  it("confirme avant de bannir depuis la fiche", async () => {
    let finish!: () => void;
    const ban = vi.spyOn(useCommunity.getState(), "ban").mockImplementation(() => new Promise<void>((resolve) => {
      finish = () => { useCommunity.getState().removeUser("approved"); resolve(); };
    }));
    openFile("approved");
    fireEvent.click(await screen.findByRole("button", { name: "Bannir" }));
    expect(ban).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(ban).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Bannir" }));
    fireEvent.click(screen.getByRole("button", { name: "Bannir et supprimer" }));
    expect(ban).toHaveBeenCalledWith("approved");
    expect(screen.getByRole("button", { name: "Suppression…" }).hasAttribute("disabled")).toBe(true);
    finish();
  });
  it("conserve le membre et la confirmation si le serveur refuse la suppression", async () => {
    vi.spyOn(useCommunity.getState(), "ban").mockRejectedValue(Error("Suppression refusée"));
    openFile("approved");
    fireEvent.click(await screen.findByRole("button", { name: "Bannir" }));
    fireEvent.click(screen.getByRole("button", { name: "Bannir et supprimer" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Bannir et supprimer" }).hasAttribute("disabled")).toBe(false));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(useCommunity.getState().users.some((user) => user.id === "approved")).toBe(true);
  });
  it("demande une confirmation avant de refuser une inscription", async () => {
    const review = vi.spyOn(useCommunity.getState(), "review").mockResolvedValue();
    openFile("pending");
    fireEvent.click(await screen.findByRole("button", { name: "Refuser" }));
    expect(review).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la décision" }));
    await waitFor(() => expect(review).toHaveBeenCalledWith("pending", "REJECTED"));
  });
  it("conserve les informations et signale honnêtement l’historique ancien", async () => {
    openFile("rejected");
    expect(await screen.findByText(/Aucune décision historisée/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "+21620000000" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accepter" })).toBeNull();
  });
  it("permet à l’admin de changer la présence et le paiement d’une séance", async () => {
    const request = openFile("approved", [session]);
    fireEvent.click(await screen.findByRole("button", { name: "Présent" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/polls/poll/attendance", expect.objectContaining({ method: "PUT", body: JSON.stringify({ entries: [{ userId: "approved", optionId: "slot", status: "PRESENT", version: 0 }] }) })));
    await waitFor(() => expect(screen.getByRole("button", { name: "Payé" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Payé" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/admin/members/approved/sessions/slot/payment", expect.objectContaining({ method: "PUT", body: JSON.stringify({ paid: true }) })));
  });
  it("offre profil, paramètres et déconnexion pour chaque rôle et ferme au clavier", () => {
    for (const user of [members[0]!, members[2]!]) {
      const result = render(<UserMenu user={user} />);
      const details = result.container.querySelector("details")!;
      details.open = true;
      expect(screen.getByRole("link", { name: "Paramètres" }).getAttribute("href")).toBe("/app/settings");
      expect(screen.getByRole("link", { name: "Mon profil" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Déconnexion" })).toBeTruthy();
      fireEvent.keyDown(screen.getByLabelText(/Menu utilisateur de/), { key: "Escape" });
      expect(details.open).toBe(false);
      result.unmount();
    }
  });
});
it("attend l’événement appinstalled au lieu de simuler une installation acceptée", async () => {
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  render(<InstallPWAButton />);
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) });
  fireEvent(window, event);
  fireEvent.click(screen.getByRole("button", { name: /Installer l’app/ }));
  await waitFor(() => expect(prompt).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: /Installer l’app/ })).toBeTruthy();
  fireEvent(window, new Event("appinstalled"));
  await waitFor(() => expect(screen.queryByRole("button", { name: /Installer l’app/ })).toBeNull());
});
