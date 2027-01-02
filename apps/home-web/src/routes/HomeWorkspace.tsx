import { ApiError } from '@photos/api-client';
import { isNative } from '@photos/native';
import { NativeFileStatus, useNativeFile } from '@photos/native/panels';
import { homeCountries, homeCurrencies } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { CheckboxField } from '@photos/ui/CheckboxField';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { Panel } from '@photos/ui/Panel';
import { RepresentationBanner } from '@photos/ui/RepresentationBanner';
import { SearchField } from '@photos/ui/SearchField';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  api,
  type Item,
  message,
  type Snapshot,
  today,
  withLists,
} from '../client';
import { BillFilters } from '../components/pages/bills/BillFilters';
import { Calendar } from '../components/pages/calendar/Calendar';
import { DebtsSearch } from '../components/pages/debts/DebtsSearch';
import { MealPlanner } from '../components/pages/meals/MealPlanner';
import { readMealView } from '../components/pages/meals/mealView';
import { Settings } from '../components/pages/settings/Settings';
import { ShoppingView } from '../components/pages/shopping/ShoppingView';
import { TransactionsOverview } from '../components/pages/transactions/TransactionsOverview';
import { ContextFilters } from '../components/views/ContextFilters';
import type { DialogState } from '../components/views/dialogState';
import { HomeNavigation } from '../components/views/HomeNavigation';
import { RecordCollection } from '../components/views/RecordCollection';
import { RecordDialogs } from '../components/views/RecordDialogs';
import { Dashboard } from '../Dashboard';
import { FinancialPrivacy, usePrivacyPreference } from '../FinancialPrivacy';
import { useHomeSession } from '../hooks/useHomeSession';
import { useNativeReminders } from '../hooks/useNativeReminders';
import { type Group, labels } from '../RecordForm';
import { monthLength, offset, weekStart } from '../utils/homePresentation';
import { isMealView, type MealView, periodRange } from '../utils/periods';
import { selectHomeRecords } from '../utils/selectHomeRecords';
import { groups, sections } from './navigation';
export function HomeWorkspace() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('view');
  const current = sections.some(([key]) => key === requested)
    ? (requested ?? 'start')
    : 'start';
  const requestedMonth = params.get('month') ?? '';
  const period = `${/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : today().slice(0, 7)}-01`;
  const query = (params.get('q') ?? '').slice(0, 120);
  const rawCountry = params.get('country');
  const country = homeCountries.find((value) => value === rawCountry);
  const rawCurrency = params.get('currency');
  const selectedCurrency = homeCurrencies.find(
    (value) => value === rawCurrency,
  );
  const [exportOpen, setExportOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [loadedView, setLoadedView] = useState('');
  const [loadedDashboardFinance, setLoadedDashboardFinance] = useState('');
  const dashboardFinanceKey = JSON.stringify([
    period,
    country,
    selectedCurrency,
  ]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<DialogState>();
  const [list, setList] = useState('');
  const [revision, reload] = useState(0);
  const [locked, setLocked] = useState(false);
  const [recipeQuery, setRecipeQuery] = useState('');
  const [mealFavorites, setMealFavorites] = useState(false);
  const [moneyType, setMoneyType] = useState('');
  const [category, setCategory] = useState('');
  const billState =
    params.get('bill') &&
    [
      'pending',
      'scheduled',
      'received',
      'upcoming',
      'cancelled',
      'overdue',
      'paid',
      'all',
    ].includes(params.get('bill') ?? '')
      ? String(params.get('bill'))
      : 'all';
  const {
    family,
    setFamily,
    account,
    allowed,
    sessionReady,
    setSessionReady,
    retrySession,
  } = useHomeSession(setSnapshot, setError);
  const privacy = usePrivacyPreference(
    account && family
      ? `${account.id}:${family.represented?.id ?? account.id}`
      : undefined,
  );
  // Meals always load a bounded window so weeks that cross months stay complete.
  const mealIdentity =
    account && family
      ? `${account.id}:${family.represented?.id ?? account.id}`
      : undefined;
  const requestedRange = params.get('range');
  const mealView: MealView = isMealView(requestedRange)
    ? requestedRange
    : readMealView(mealIdentity);
  const rangeParam = current === 'meals' ? mealView : requestedRange;
  const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '')
    ? String(params.get('date'))
    : today();
  // Matches the calendar: a date outside the selected period starts on its first day.
  const anchorDate = requestedDate.startsWith(period.slice(0, 7))
    ? requestedDate
    : period;
  const mealWindow =
    current === 'meals'
      ? (({ start, end }) => ({ from: start, to: end }))(
          periodRange(mealView, anchorDate),
        )
      : current === 'calendar' &&
          ['day', 'week', 'month'].includes(rangeParam ?? '')
        ? rangeParam === 'day'
          ? { from: anchorDate, to: anchorDate }
          : rangeParam === 'week'
            ? {
                from: weekStart(anchorDate),
                to: offset(weekStart(anchorDate), 6),
              }
            : {
                from: `${period.slice(0, 7)}-01`,
                to: offset(
                  `${period.slice(0, 7)}-01`,
                  monthLength(period.slice(0, 7)) - 1,
                ),
              }
        : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Mutations reload the current period.
  useEffect(() => {
    if (!allowed) return;
    const request = new AbortController();
    const values = new URLSearchParams({
      month: period,
      view: current,
      ...(country ? { country } : {}),
      ...(selectedCurrency ? { currency: selectedCurrency } : {}),
      ...(current === 'recipes' && recipeQuery
        ? { q: recipeQuery.slice(0, 120) }
        : (current === 'money' || current === 'debts') && query
          ? { q: query }
          : {}),
      ...(current === 'shopping' && list ? { list } : {}),
      ...(current === 'money' && moneyType ? { kind: moneyType } : {}),
      ...(current === 'money' && category ? { category } : {}),
      ...(current === 'bills' ? { billState } : {}),
      ...(['bills', 'start', 'meals', 'calendar'].includes(current)
        ? { today: today() }
        : {}),
      ...(mealWindow ? { from: mealWindow.from, to: mealWindow.to } : {}),
    });
    void api.home<Snapshot>(`?${values}`, {}, request.signal).then(
      (value) => {
        if (!request.signal.aborted) {
          setSnapshot(withLists(value));
          setLoadedView(current);
          if (current === 'start')
            setLoadedDashboardFinance(dashboardFinanceKey);
          setError('');
        }
      },
      (failure) => {
        if (request.signal.aborted) return;
        if (
          failure instanceof ApiError &&
          [401, 403, 409].includes(failure.status)
        ) {
          setSnapshot(undefined);
          if (failure.code === 'APPLICATION_ACCESS_DENIED')
            setFamily(undefined);
        }
        setError(message(failure));
      },
    );
    return () => request.abort();
  }, [
    allowed,
    period,
    query,
    revision,
    current,
    country,
    selectedCurrency,
    recipeQuery,
    list,
    moneyType,
    category,
    billState,
    rangeParam,
    anchorDate,
  ]);
  async function more(group: Group) {
    const position = snapshot?.nextOffsets[group];
    if (position === undefined || locked) return;
    setLocked(true);
    try {
      const filter = new URLSearchParams({
        month: period,
        view: current,
        group,
        offset: String(position),
        ...(country ? { country } : {}),
        ...(selectedCurrency ? { currency: selectedCurrency } : {}),
        today: today(),
        ...(mealWindow ? { from: mealWindow.from, to: mealWindow.to } : {}),
        ...(current === 'recipes' && recipeQuery
          ? { q: recipeQuery.slice(0, 120) }
          : (current === 'money' || current === 'debts') && query
            ? { q: query }
            : {}),
        ...(current === 'shopping' && list ? { list } : {}),
        ...(current === 'money' && moneyType ? { kind: moneyType } : {}),
        ...(current === 'money' && category ? { category } : {}),
        ...(current === 'bills' ? { billState, today: today() } : {}),
      });
      const page = withLists(await api.home<Snapshot>(`?${filter}`));
      setSnapshot((previous) =>
        previous && previous === snapshot
          ? {
              ...previous,
              data: {
                ...previous.data,
                [group]: [...previous.data[group], ...page.data[group]],
              },
              nextOffsets: {
                ...previous.nextOffsets,
                [group]: page.nextOffsets[group],
              },
            }
          : previous,
      );
    } catch (failure) {
      setError(message(failure));
    } finally {
      setLocked(false);
    }
  }
  function edit(group: Group, item?: Partial<Item>) {
    setDialog({ kind: 'edit', group, item });
  }
  function changed() {
    setDialog(undefined);
    reload((value) => value + 1);
  }
  async function action(path: `/${string}`, options: RequestInit) {
    await api.home(path, options);
    changed();
  }
  /** Runs a quick mutation and reports whether it was saved. */
  async function attempt(path: `/${string}`, options: RequestInit) {
    if (locked) return false;
    setLocked(true);
    setError('');
    try {
      await action(path, options);
      return true;
    } catch (failure) {
      setError(message(failure));
      return false;
    } finally {
      setLocked(false);
    }
  }
  async function quick(path: `/${string}`, options: RequestInit) {
    await attempt(path, options);
  }
  const applications = family?.applications ?? [];
  useNativeReminders({ allowed: !!allowed, applications, revision });
  const ledgerFile = useNativeFile();
  const data = snapshot?.data;
  const selectedList =
    data?.shopping_lists.find((row) => row.id === list) ??
    data?.shopping_lists[0];
  const { display, cardName } = selectHomeRecords({
    data,
    selectedList,
    recipeQuery,
    mealFavorites,
    moneyType,
    category,
    billState,
  });
  const title = sections.find(([key]) => key === current)?.[1] ?? 'Inicio';
  const sectionUrl = (view: string) =>
    `/?${new URLSearchParams({
      view,
      month: period.slice(0, 7),
      ...(country ? { country } : {}),
      ...(selectedCurrency ? { currency: selectedCurrency } : {}),
    })}`;
  const filterControls = (
    <ContextFilters
      current={current}
      period={period}
      params={params}
      setParams={setParams}
      country={country}
      selectedCurrency={selectedCurrency}
    />
  );
  const workspace = (
    <div className="home-workspace">
      <HomeNavigation
        allowed={allowed}
        applications={applications}
        current={current}
        admin={family?.admin}
        sectionUrl={sectionUrl}
        togglePrivacy={privacy.toggle}
      />
      <main className="home-main">
        {family?.represented && (
          <RepresentationBanner name={family.represented.name} />
        )}
        {error && <Feedback error>{error}</Feedback>}
        {notice && <Feedback>{notice}</Feedback>}
        {!sessionReady ? (
          <Feedback>Comprobando la sesión…</Feedback>
        ) : !allowed ? (
          <Panel>
            <h1>Home</h1>
            <p>
              {family
                ? 'Tu cuenta no tiene acceso a Home.'
                : 'Consulta tu cuenta para abrir Home.'}
            </p>
            <div className="home-actions home-access-actions">
              <a href="/auth/">Ir a Mi espacio familiar</a>
              {!family && error && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSessionReady(false);
                    setError('');
                    retrySession((value) => value + 1);
                  }}
                >
                  Reintentar sesión
                </Button>
              )}
            </div>
          </Panel>
        ) : !snapshot || !data || loadedView !== current ? (
          error ? (
            <Button
              onClick={() => {
                setError('');
                reload((value) => value + 1);
              }}
            >
              Volver a cargar Home
            </Button>
          ) : (
            <Feedback>Cargando el hogar…</Feedback>
          )
        ) : (
          <>
            {current === 'start' ? (
              <Dashboard
                snapshot={snapshot}
                name={
                  (family?.represented?.name ?? account?.name ?? 'familia')
                    .trim()
                    .split(/\s+/)[0] || 'familia'
                }
                filters={filterControls}
                finances={
                  loadedDashboardFinance === dashboardFinanceKey
                    ? 'ready'
                    : error
                      ? 'error'
                      : 'loading'
                }
                locked={locked}
                edit={edit}
                quick={quick}
                onToggle={privacy.toggle}
                sectionUrl={sectionUrl}
              />
            ) : (
              <div className="home-toolbar">
                <h1>{title}</h1>
                {!['recipes', 'shopping', 'settings', 'meals'].includes(
                  current,
                ) && filterControls}
              </div>
            )}
            {current === 'debts' && (
              <DebtsSearch
                params={params}
                query={query}
                setParams={setParams}
              />
            )}
            {current === 'calendar' && (
              <Calendar
                snapshot={snapshot}
                period={period}
                edit={edit}
                mode="calendar"
              />
            )}
            {current === 'calendar' &&
              (['meals', 'events', 'bills', 'goals'] as Group[]).map(
                (group) =>
                  snapshot.nextOffsets[group] !== undefined && (
                    <Button
                      key={group}
                      variant="secondary"
                      disabled={locked}
                      onClick={() => void more(group)}
                    >
                      Cargar más {labels[group].toLowerCase()}
                    </Button>
                  ),
              )}
            {current === 'meals' && (
              <>
                <div className="home-actions">
                  <Button onClick={() => edit('meals', { day: anchorDate })}>
                    <Icon name="plus" />
                    Planificar comida
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setDialog({
                        kind: 'generate',
                        view: mealView,
                        anchor: anchorDate,
                      })
                    }
                  >
                    <Icon name="check" />
                    Lista de compras
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setDialog({
                        kind: 'copy',
                        view: mealView,
                        anchor: anchorDate,
                      })
                    }
                  >
                    <Icon name="copy" />
                    Copiar menú
                  </Button>
                  <CheckboxField
                    label="Solo favoritas"
                    checked={mealFavorites}
                    onChange={(event) =>
                      setMealFavorites(event.currentTarget.checked)
                    }
                  />
                </div>
                <MealPlanner
                  anchor={anchorDate}
                  view={mealView}
                  identity={mealIdentity}
                  meals={display('meals')}
                  recipes={data.recipes}
                  edit={edit}
                  remove={(item) =>
                    setDialog({ kind: 'remove', group: 'meals', item })
                  }
                />
                {snapshot.nextOffsets.meals !== undefined && (
                  <Button
                    variant="secondary"
                    disabled={locked}
                    onClick={() => void more('meals')}
                  >
                    Cargar más comidas
                  </Button>
                )}
              </>
            )}
            {current === 'shopping' && (
              <ShoppingView
                lists={data.shopping_lists}
                items={display('shopping_items')}
                selectedList={selectedList}
                setList={setList}
                locked={locked}
                hasMore={snapshot.nextOffsets.shopping_items !== undefined}
                more={() => void more('shopping_items')}
                edit={edit}
                quick={attempt}
                setDialog={setDialog}
              />
            )}
            {current === 'recipes' && (
              <SearchField
                name="recipe-search"
                label="Buscar recetas"
                value={recipeQuery}
                onChange={(event) => setRecipeQuery(event.currentTarget.value)}
              />
            )}
            {current === 'bills' && (
              <BillFilters
                params={params}
                billState={billState}
                setParams={setParams}
              />
            )}
            {current === 'money' && (
              <TransactionsOverview
                snapshot={snapshot}
                params={params}
                setParams={setParams}
                query={query}
                moneyType={moneyType}
                setMoneyType={setMoneyType}
                category={category}
                setCategory={setCategory}
                hidden={privacy.hidden}
                openExport={() => setExportOpen(true)}
                ledgerUrl={api.homeLedgerUrl(period, {
                  country,
                  currency: selectedCurrency,
                })}
              />
            )}
            {current === 'settings' && family?.admin && (
              <Settings snapshot={snapshot} locked={locked} quick={quick} />
            )}
            {(groups[current] ?? []).map((group) => (
              <RecordCollection
                key={group}
                group={group}
                records={display(group)}
                selectedList={selectedList}
                setList={setList}
                period={period}
                snapshot={snapshot}
                locked={locked}
                edit={edit}
                more={more}
                quick={quick}
                setDialog={setDialog}
                changed={changed}
                cardName={cardName}
                canLinkDocuments={applications.includes('documents')}
              />
            ))}
            <RecordDialogs
              dialog={dialog}
              cardName={cardName}
              data={data}
              snapshot={snapshot}
              period={period}
              applications={applications}
              country={country}
              selectedCurrency={selectedCurrency}
              action={action}
              changed={changed}
              locked={locked}
              error={error}
              setDialog={setDialog}
              setLocked={setLocked}
              setError={setError}
              setNotice={setNotice}
            />
          </>
        )}
      </main>
      {exportOpen && (
        <ConfirmDialog
          title="Exportar movimientos"
          message="El archivo CSV contiene los importes reales aunque estén ocultos en pantalla."
          confirmLabel="Descargar CSV"
          onClose={() => setExportOpen(false)}
          onConfirm={() => {
            const url = api.homeLedgerUrl(period, {
              country,
              currency: selectedCurrency,
            });
            // Android downloads with the Bearer session into Descargas.
            if (isNative())
              return ledgerFile.download({
                url,
                fileName: `movimientos-${period.slice(0, 7)}.csv`,
                mimeType: 'text/csv',
              });
            window.location.assign(url);
          }}
        />
      )}
      <NativeFileStatus file={ledgerFile} />
    </div>
  );
  return (
    <FinancialPrivacy.Provider value={privacy.hidden}>
      {workspace}
    </FinancialPrivacy.Provider>
  );
}
