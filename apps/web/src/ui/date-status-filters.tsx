import { useState, type FormEvent } from "react";
import { Field, StatusSelect } from "./components";

export interface DateStatusFilters<Status extends string> {
  dateFrom: string;
  dateTo: string;
  status: Status | "";
}

export function DateStatusFilterForm<Status extends string>({
  prefix,
  applied,
  defaults,
  labels,
  onApply,
  fromLabel = "Dari tanggal",
  toLabel = "Sampai tanggal",
}: {
  prefix: string;
  applied: DateStatusFilters<Status>;
  defaults: DateStatusFilters<Status>;
  labels: Record<Status, string>;
  onApply: (filters: DateStatusFilters<Status>) => void;
  fromLabel?: string;
  toLabel?: string;
}) {
  const [draft, setDraft] = useState(applied);
  const [dateError, setDateError] = useState<string>();
  const canReset = [draft, applied].some(
    (filters) =>
      filters.dateFrom !== defaults.dateFrom ||
      filters.dateTo !== defaults.dateTo ||
      filters.status !== defaults.status,
  );
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo) {
      setDateError(
        "Tanggal akhir harus sama dengan atau sesudah tanggal awal.",
      );
      return;
    }
    setDateError(undefined);
    onApply(draft);
  }
  function reset() {
    setDateError(undefined);
    setDraft(defaults);
    onApply(defaults);
  }
  return (
    <form className="history-filters" onSubmit={apply} noValidate>
      <Field id={`${prefix}-date-from`} label={fromLabel}>
        <input
          id={`${prefix}-date-from`}
          type="date"
          value={draft.dateFrom}
          onChange={(event) => {
            setDateError(undefined);
            setDraft({ ...draft, dateFrom: event.target.value });
          }}
        />
      </Field>
      <Field id={`${prefix}-date-to`} label={toLabel}>
        <input
          id={`${prefix}-date-to`}
          type="date"
          value={draft.dateTo}
          aria-invalid={dateError ? true : undefined}
          aria-describedby={dateError ? `${prefix}-date-error` : undefined}
          onChange={(event) => {
            setDateError(undefined);
            setDraft({ ...draft, dateTo: event.target.value });
          }}
        />
      </Field>
      <Field id={`${prefix}-status`} label="Status">
        <StatusSelect
          id={`${prefix}-status`}
          value={draft.status}
          onChange={(event) =>
            setDraft({ ...draft, status: event.target.value as Status | "" })
          }
        >
          <option value="">Semua status</option>
          {Object.entries(labels).map(([value, label]) => (
            <option key={value} value={value}>
              {String(label)}
            </option>
          ))}
        </StatusSelect>
      </Field>
      <div className="history-filter-actions">
        <button className="button button-secondary" type="submit">
          Terapkan
        </button>
        {canReset && (
          <button
            className="button button-secondary"
            type="button"
            onClick={reset}
          >
            Reset
          </button>
        )}
      </div>
      {dateError && (
        <p
          id={`${prefix}-date-error`}
          className="field-error history-date-error"
          role="alert"
        >
          {dateError}
        </p>
      )}
    </form>
  );
}
