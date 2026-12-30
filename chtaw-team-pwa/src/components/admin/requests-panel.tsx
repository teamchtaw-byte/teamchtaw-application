"use client";
import { MEMBERS_PAGE_SIZE } from "@/lib/pagination";
import { useCopy, currentLanguage } from "@/lib/i18n";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Search, SlidersHorizontal, ChevronDown, ChevronRight, RotateCcw, MailCheck, MailWarning } from "lucide-react";
import { useCommunity } from "@/stores/community";
import { Avatar, Empty, StatusBadge, attempt } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import {
  defaultRequestFilters,
  isValidRequestPeriod,
  type RequestFilters,
} from "@/features/requests";
import type { User } from "@/types";
import { usersService, type AdmissionDecision } from "@/services/users.service";
import { useRemote, LoadState } from "./attendance-panel";
import styles from "./members-panel.module.css";
import list from "./member-list.module.css";
import Link from "next/link";
import { MemberBulkActions } from "./member-bulk-actions";
import bulkStyles from "./bulk-actions.module.css";

import { StudentsExport } from "./students-export";
import { useMembersPage } from "./use-members-page";
import { studentSchoolsService } from "@/services/student-schools.service";

export function MemberStatus({ user }: { user: User }) {
  const { text: copy } = useCopy();
  const EmailIcon = user.emailVerified ? MailCheck : MailWarning;
  return (
    <div className={styles.statusStack}>
      <StatusBadge status={user.status} />
      {process.env.NEXT_PUBLIC_AUTH_PROVIDER === "firebase" && (
        <span className={styles.emailStatus}>
          <EmailIcon size={13} aria-hidden="true" />
          <span>{copy(user.emailVerified ? "E-mail vérifié" : "E-mail non vérifié")}</span>
        </span>
      )}
    </div>
  );
}

export function Assignment({ user, close }: { user: User; close: () => void }) {
  const { text: copy } = useCopy();
  const store = useCommunity();
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const memberships = store.groups.filter((g) => g.memberIds.includes(user.id));
  const selected = store.groups.find((g) => g.id === target);
  const alreadyAssigned = !!selected?.memberIds.includes(user.id);
  const eligible = user.status === "APPROVED";
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) close();
      }}
      title={`Affecter ${user.firstName} à un groupe`}
    >
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || !eligible || !selected || selected.isGeneral || (alreadyAssigned && !source))
            return;
          setBusy(true);
          const saved = await attempt(
            () =>
              source
                ? store.move(user.id, source, target)
                : store.membership(target, user.id, true),
            source ? copy("Groupe changé avec succès") : copy("Affectation enregistrée"),
          );
          setBusy(false);
          if (saved) close();
        }}
      >
        <p>
          {" "}
          {copy("Groupes actuels :")}{" "}
          {memberships.map((g) => g.name).join(", ") || copy("Aucun groupe")}
        </p>
        <p className="muted">
          {copy(
            "Le groupe général est automatique. Un membre peut rejoindre plusieurs groupes privés.",
          )}{" "}
        </p>
        {!eligible && (
          <p role="status">
            {copy("Acceptez d’abord la demande pour pouvoir affecter ce membre à un groupe.")}{" "}
          </p>
        )}
        <label>
          {copy("Rechercher un groupe")}{" "}
          <input value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <fieldset className="request-group-options" disabled={busy || !eligible}>
          <legend> {copy("Choisir le groupe de destination")} </legend>
          {store.groups
            .filter((g) =>
              g.name.toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr")),
            )
            .map((g) => (
              <label className="membership-row" key={g.id}>
                <span>
                  {g.name}
                  {g.isGeneral
                    ? " · Automatique"
                    : g.memberIds.includes(user.id)
                      ? " · Déjà affecté"
                      : ""}
                </span>
                <input
                  type="radio"
                  name="request-group"
                  value={g.id}
                  checked={target === g.id}
                  disabled={g.isGeneral}
                  onChange={() => {
                    setTarget(g.id);
                    if (source === g.id) setSource("");
                  }}
                />
              </label>
            ))}
          {!store.groups.some((g) =>
            g.name.toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr")),
          ) && <p> {copy("Aucun groupe trouvé.")} </p>}
        </fieldset>
        {eligible && user.role !== "ADMIN" && (
          <label>
            {copy("Changer de groupe (facultatif)")}{" "}
            <select value={source} disabled={busy} onChange={(e) => setSource(e.target.value)}>
              <option value=""> {copy("Conserver les groupes actuels")} </option>
              {memberships
                .filter((g) => !g.isGeneral && g.id !== target)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {copy("Remplacer")} {g.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {selected && (
          <p role="status">
            {copy("Destination :")} {selected.name}
            {alreadyAssigned ? " (déjà affecté)" : ""}.
            {source && " L’appartenance au groupe source sera retirée."}
          </p>
        )}
        <div className="row wrap">
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>
            {copy("Annuler")}{" "}
          </Button>
          <Button
            type="submit"
            disabled={
              busy ||
              !eligible ||
              !selected ||
              selected.isGeneral ||
              source === target ||
              (alreadyAssigned && !source)
            }
          >
            {busy ? copy("Enregistrement…") : copy("Confirmer l’affectation")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function MembersPanel({
  initialStatus = "ALL",
}: {
  initialStatus?: RequestFilters["status"];
}) {
  const { text: copy } = useCopy();
  const store = useCommunity();
  const id = useId();
  const [filters, setFilters] = useState<RequestFilters>({
    ...defaultRequestFilters,
    status: initialStatus,
  });
  const [advanced, setAdvanced] = useState(false);
  const [schools, setSchools] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let active = true;
    void studentSchoolsService.official().then((list) => { if (active && Array.isArray(list)) setSchools(list); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [period, setPeriod] = useState({ start: "", end: "" });
  const [page, setPage] = useState(1);
  const members = useMembersPage(filters, page);
  const counts = members.data?.counts;
  const totalMembers = counts?.ALL ?? 0;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const isAdmin = store.users.some((user) => user.id === store.session?.userId && user.role === "ADMIN");
  const tabsRef = useRef<HTMLDivElement>(null);
  const [moreTabs, setMoreTabs] = useState(false);
  useEffect(() => {
    const tabs = tabsRef.current;
    if (!tabs) return;
    const measure = () => setMoreTabs(tabs.scrollWidth - tabs.clientWidth - tabs.scrollLeft > 2);
    const observer = new ResizeObserver(measure);
    observer.observe(tabs);
    for (const tab of tabs.children) observer.observe(tab);
    tabs.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      tabs.removeEventListener("scroll", measure);
    };
  }, [totalMembers]);
  const update = (patch: Partial<RequestFilters>) => {
    if (bulkBusy) return;
    setSelectedIds([]);
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const invalidRange = !isValidRequestPeriod(period.start, period.end);
  const resultCount = members.data?.total ?? 0;
  const reset = () => {
    update({ ...defaultRequestFilters, status: "ALL" });
    setPeriod({ start: "", end: "" });
    setAdvanced(false);
  };
  const tabs = [
    { value: "ALL", label: "Tous les membres" },
    { value: "PENDING", label: "En attente" },
    { value: "APPROVED", label: "Acceptées" },
    { value: "REJECTED", label: "Refusées" },
  ] as const;
  const periodApplied = !!(filters.start || filters.end);
  const periodChanged = period.start !== filters.start || period.end !== filters.end;
  const pages = Math.max(1, Math.ceil(resultCount / MEMBERS_PAGE_SIZE));
  const currentPage = members.data?.page ?? page;
  const pageMembers = (members.data?.items ?? []).map(user => ({ ...(store.users.find(cached => cached.id === user.id) ?? user), phone: user.phone }));
  const selectable = (user: User) => user.role === "USER" && (user.status === "APPROVED" || user.status === "PENDING");
  const pageIds = pageMembers.filter(selectable).map((user) => user.id);
  const selected = store.users.filter((user) => selectedIds.includes(user.id) && selectable(user));
  const pageSelected = pageIds.filter((id) => selectedIds.includes(id)).length;
  return (
    <>
      <header className="page-heading requests-heading">
        <div>
          <span className="eyebrow"> {copy("ESPACE ADMIN · ADHÉSIONS")} </span>
          <h1 id={`${id}-heading`}> {copy("Gestion des membres")} </h1>
          <p className="muted">
            {copy("Gérez les membres, les demandes d’adhésion et leurs groupes.")}{" "}
          </p>
        </div>
        {isAdmin && <StudentsExport />}
      </header>
      <div className="stats-grid members-stats" aria-label={copy("Statistiques des comptes")}>
        {[
          { label: "Total des membres", value: totalMembers },
          {
            label: "Demandes en attente",
            value: counts?.PENDING ?? 0,
          },
          {
            label: "Membres approuvés",
            value: counts?.APPROVED ?? 0,
          },
          {
            label: "Demandes refusées",
            value: counts?.REJECTED ?? 0,
          },
        ].map((stat) => (
          <div className="stat-card" key={copy(stat.label)}>
            <span>{copy(stat.label)}</span>
            <strong>{members.loading ? "…" : stat.value}</strong>
          </div>
        ))}
      </div>
      <p className="tiny muted">
        {" "}
        {copy(
          "Un compte représente une inscription : les statuts ci-dessus comptent les comptes, pas les affectations aux groupes.",
        )}{" "}
      </p>
      <section className={`panel requests-panel ${styles.panel}`} aria-labelledby={`${id}-heading`}>
        <div className={styles.tabsShell}>
        <div ref={tabsRef} className="request-status-tabs" role="tablist" aria-label="Statut des membres">
          {tabs.map((tab, index) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              id={`${id}-${tab.value}`}
              aria-selected={filters.status === tab.value}
              aria-controls={`${id}-results`}
              tabIndex={filters.status === tab.value ? 0 : -1}
              onClick={() => update({ status: tab.value })}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : event.key === "ArrowLeft"
                      ? (index + tabs.length - 1) % tabs.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : null;
                if (next === null) return;
                event.preventDefault();
                update({ status: tabs[next].value });
                document.getElementById(`${id}-${tabs[next].value}`)?.focus();
              }}
            >
              {copy(tab.label)}
              <span>
                {members.loading ? "…" : counts?.[tab.value] ?? 0}
              </span>
            </button>
          ))}
        </div>
        {moreTabs && <span className={styles.tabsHint} aria-hidden="true"><ChevronRight size={16} /></span>}
        </div>
        <div className="request-primary-filters">
          <label className="request-search">
            {copy("Rechercher un membre")}{" "}
            <span className="request-search-input">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                maxLength={254}
                value={filters.search}
                onChange={(e) => update({ search: e.target.value })}
                placeholder={copy("Nom, prénom ou email…")}
                aria-label={copy("Rechercher par nom, prénom ou email")}
              />
            </span>
          </label>
          <label>
            {copy("Trier par")}{" "}
            <select
              value={filters.order}
              onChange={(e) => update({ order: e.target.value as RequestFilters["order"] })}
            >
              <option value="recent"> {copy("Les plus récentes")} </option>
              <option value="oldest"> {copy("Les plus anciennes")} </option>
              <option value="school"> {copy("Lycée (A → Z)")} </option>
            </select>
          </label>
          <label>
            {copy("Groupe")}{" "}
            <select value={filters.groupId} onChange={(e) => update({ groupId: e.target.value })}>
              <option value=""> {copy("Tous les groupes")} </option>
              {store.groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </label>
          <label className={list.school}>
            {copy("Lycée")}{" "}
            <select value={filters.schoolId} onChange={(e) => update({ schoolId: e.target.value })}>
              <option value=""> {copy("Tous les lycées")} </option>
              {schools.map((school) => (
                <option key={school.id} value={school.id}>{school.name}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="request-filter-actions">
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={advanced}
            aria-controls={`${id}-advanced`}
            onClick={() => setAdvanced(!advanced)}
          >
            <SlidersHorizontal size={16} aria-hidden="true" /> {copy("Filtres avancés")}{" "}
            {periodApplied && (
              <span className="request-period-dot" aria-label={copy("Période active")} />
            )}
            <ChevronDown
              size={15}
              aria-hidden="true"
              className={advanced ? "request-chevron-open" : ""}
            />
          </Button>
          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw size={14} aria-hidden="true" /> {copy("Réinitialiser")}{" "}
          </Button>
        </div>
        <form
          id={`${id}-advanced`}
          className="request-advanced"
          hidden={!advanced}
          onSubmit={(event) => {
            event.preventDefault();
            if (!invalidRange) update({ start: period.start, end: period.end });
          }}
        >
          <div className="request-period-fields">
            <label>
              {copy("Date de début")}{" "}
              <input
                type="date"
                value={period.start}
                aria-invalid={invalidRange}
                aria-describedby={`${id}-period-help${invalidRange ? ` ${id}-period-error` : ""}`}
                onChange={(e) => setPeriod((p) => ({ ...p, start: e.target.value }))}
              />
            </label>
            <label>
              {copy("Date de fin")}{" "}
              <input
                type="date"
                value={period.end}
                aria-invalid={invalidRange}
                aria-describedby={`${id}-period-help${invalidRange ? ` ${id}-period-error` : ""}`}
                onChange={(e) => setPeriod((p) => ({ ...p, end: e.target.value }))}
              />
            </label>
            <Button type="submit" size="sm" disabled={invalidRange || !periodChanged}>
              {copy("Appliquer la période")}{" "}
            </Button>
          </div>
          <p id={`${id}-period-help`} className="tiny muted">
            {copy(
              "Pour une journée précise, choisissez la même date de début et de fin. Une seule borne suffit également.",
            )}{" "}
          </p>
          {invalidRange && (
            <p id={`${id}-period-error`} className="error" role="alert">
              {copy("La date de fin doit être postérieure ou égale à la date de début.")}{" "}
            </p>
          )}
          {periodApplied && !periodChanged && (
            <p className="tiny request-period-confirmed" role="status">
              {copy("Période appliquée.")}{" "}
            </p>
          )}
        </form>
        <div
          id={`${id}-results`}
          role="tabpanel"
          aria-labelledby={`${id}-${filters.status}`}
          tabIndex={0}
          aria-busy={members.loading}
        >
          {members.error && (
            <div className="request-error" role="alert">
              <p className="error">{copy(members.error)}</p>
              <Button
                size="sm"
                variant="secondary"
                disabled={members.loading}
                onClick={members.refresh}
              >
                {copy("Réessayer")}{" "}
              </Button>
            </div>
          )}
          <p className="request-results-count" role="status" aria-live="polite">
            {members.loading
              ? copy("Actualisation des membres…")
              : copy("{count} résultat(s) sur {total} compte(s)", {
                  count: resultCount,
                  total: totalMembers,
                })}
          </p>
          {isAdmin && <>
            <label className={bulkStyles.pageSelection}><input className={bulkStyles.selection} type="checkbox"
              aria-label={copy("Sélectionner les membres de cette page")} checked={pageIds.length > 0 && pageSelected === pageIds.length}
              aria-checked={pageSelected > 0 && pageSelected < pageIds.length ? "mixed" : pageIds.length > 0 && pageSelected === pageIds.length}
              ref={(input) => { if (input) input.indeterminate = pageSelected > 0 && pageSelected < pageIds.length; }}
              disabled={bulkBusy || !pageIds.length} onChange={(event) => setSelectedIds((previous) => event.target.checked ? [...new Set([...previous, ...pageIds])] : previous.filter((id) => !pageIds.includes(id)))} />{copy("Sélectionner les membres de cette page")}</label>
            <MemberBulkActions selected={selected} clear={() => setSelectedIds([])} onBusy={setBulkBusy}
              onDone={(ids) => { setSelectedIds((previous) => previous.filter((id) => !ids.includes(id))); members.refresh(); }} />
          </>}
          {members.loading && !totalMembers && (
            <div className="request-loading" role="status">
              <span className="skeleton" />
              {copy("Chargement des membres…")}
            </div>
          )}
          <ul className={list.list} aria-label={copy("Liste des membres")} inert={bulkBusy}>
            {pageMembers.map((u) => (
              <li key={u.id} className={list.row}>
                {isAdmin && <input className={bulkStyles.selection} type="checkbox"
                  aria-label={copy("Sélectionner {name}", { name: `${u.firstName} ${u.lastName}` })} disabled={bulkBusy || !selectable(u)}
                  checked={selected.some((user) => user.id === u.id)} onChange={(event) => setSelectedIds((previous) => event.target.checked ? [...previous, u.id] : previous.filter((id) => id !== u.id))} />}
                <Avatar user={u} />
                <div className={list.text}>
                  <strong>{u.firstName} {u.lastName}</strong>
                  <span>{u.establishment?.name ?? u.establishmentSuggestion?.name ?? copy("Lycée non renseigné")}</span>
                  <span>{u.phone || copy("Téléphone non renseigné")}</span>
                  {u.status !== "APPROVED" && <StatusBadge status={u.status} />}
                </div>
                <Link className="btn btn-secondary btn-small" href={`/admin/users/${u.id}`}
                  aria-label={copy("Détails de {name}", { name: `${u.firstName} ${u.lastName}` })}>
                  {copy("Détails")}<ChevronRight size={14} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          {!resultCount && !members.loading && !members.error && (
            <Empty
              title={
                totalMembers
                  ? copy("Aucun membre ne correspond")
                  : copy("Aucun membre pour le moment")
              }
            >
              {totalMembers
                ? copy("Essayez un autre statut ou ajustez vos filtres pour retrouver une demande.")
                : copy(
                    "Les nouvelles demandes d’adhésion apparaîtront ici dès l’inscription d’un membre.",
                  )}
            </Empty>
          )}
          {!resultCount &&
            !members.loading &&
            !members.error &&
            totalMembers > 0 && (
              <div className="request-empty-action">
                <Button variant="secondary" onClick={reset}>
                  {copy("Réinitialiser les filtres")}{" "}
                </Button>
              </div>
            )}
          {resultCount > 0 && (
            <nav
              className="row wrap between request-pagination"
              aria-label={copy("Pagination des demandes")}
            >
              <Button
                variant="secondary"
                disabled={currentPage === 1 || members.loading || bulkBusy}
                onClick={() => setPage(currentPage - 1)}
              >
                {copy("Précédent")}{" "}
              </Button>
              <span>
                {copy("Page")} {currentPage} {copy("sur")} {pages}
              </span>
              <Button
                variant="secondary"
                disabled={currentPage === pages || members.loading || bulkBusy}
                onClick={() => setPage(currentPage + 1)}
              >
                {copy("Suivant")}{" "}
              </Button>
            </nav>
          )}
        </div>
      </section>
    </>
  );
}

export function DecisionHistory({ userId }: { userId: string }) {
  const { text: copy } = useCopy();
  const load = useCallback(() => usersService.decisions(userId), [userId]);
  const remote = useRemote<AdmissionDecision[]>(load);
  return (
    <section>
      <h3> {copy("Historique des décisions")} </h3>
      <LoadState {...remote} retry={remote.refresh} />
      {remote.data?.map((entry) => (
        <p key={entry.id}>
          {new Date(entry.createdAt).toLocaleString(currentLanguage() === "en" ? "en-GB" : "fr-FR")}{" "}
          · {entry.status === "APPROVED" ? copy("Acceptée") : copy("Refusée")} {copy("par")}{" "}
          {entry.actor.firstName} {entry.actor.lastName}
        </p>
      ))}
      {remote.data?.length === 0 && (
        <p className="muted">
          {" "}
          {copy(
            "Aucune décision historisée. Les décisions antérieures à cette version ne disposent pas d’une date ni d’un auteur enregistrés.",
          )}{" "}
        </p>
      )}
    </section>
  );
}

export function MemberGroups({ userId, close }: { userId: string; close: () => void }) {
  const { text: copy } = useCopy();
  const store = useCommunity();
  const user = store.users.find((member) => member.id === userId);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) close();
      }}
      title={`Groupes de ${user.firstName}`}
    >
      <p className="muted">
        {" "}
        {copy(
          "Le groupe général est automatique. Les administrateurs ne peuvent pas être retirés d’un groupe.",
        )}{" "}
      </p>
      {store.groups
        .filter((group) => group.memberIds.includes(userId))
        .map((group) => (
          <div className="setting-row" key={group.id}>
            <strong>{group.name}</strong>
            {!group.isGeneral && user.role !== "ADMIN" && (
              <Button variant="secondary" disabled={busy} onClick={() => setRemoving(group.id)}>
                {" "}
                {copy("Retirer")}{" "}
              </Button>
            )}
          </div>
        ))}
      {removing && (
        <div role="alert">
          <p> {copy("Confirmer le retrait de ce groupe privé ?")} </p>
          <div className="row wrap">
            <Button disabled={busy} variant="secondary" onClick={() => setRemoving(null)}>
              {" "}
              {copy("Annuler")}{" "}
            </Button>
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const saved = await attempt(
                  () => store.membership(removing, userId, false),
                  copy("Affectation retirée"),
                );
                setBusy(false);
                if (saved) setRemoving(null);
              }}
            >
              {" "}
              {copy("Confirmer le retrait")}{" "}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
