import { AIRCON_C, COOL_C, type AirField } from "../airflow";

/** How far the aircons have cooled the home. Needs an aircon's temperatures. */
export function CoolingReadings({ air }: { air: AirField }) {
  if (air.meanTempC == null || air.coolShare == null) return null;
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
      <dt className="text-muted-foreground">Aircons set to</dt>
      <dd className="text-right tabular-nums">{AIRCON_C} °C</dd>
      <dt className="text-muted-foreground">
        {air.tempSettled ? "Settled after" : "Cooling for"}
      </dt>
      <dd className="text-right tabular-nums">
        {air.tempSettled ? "~" : ""}
        {Math.max(1, Math.round(air.elapsedMin ?? 0))} min
        {air.tempSettled ? "" : "…"}
      </dd>
      <dt className="text-muted-foreground">Whole-home average</dt>
      <dd className="text-right tabular-nums">{air.meanTempC.toFixed(1)} °C</dd>
      <dt className="text-muted-foreground">At or below {COOL_C} °C</dt>
      <dd className="text-right tabular-nums">
        {Math.round(air.coolShare * 100)} %
      </dd>
    </dl>
  );
}
