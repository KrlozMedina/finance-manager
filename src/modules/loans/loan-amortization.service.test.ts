import { describe, expect, it } from "vitest";

import {
  generateFrenchAmortizationSchedule,
  generateVariablePrincipalSchedule,
  type LoanAmortizationInput,
} from "./loan-amortization.service";

const baseInput: LoanAmortizationInput = {
  principalMinor: 10_000_000,
  interestRateEa: "18",
  installmentCount: 12,
  paymentFrequency: "monthly",
  firstPaymentDate: new Date("2027-01-15T12:00:00.000Z"),
};

describe("generateFrenchAmortizationSchedule", () => {
  it("genera el número de cuotas solicitado y liquida el capital", () => {
    const schedule = generateFrenchAmortizationSchedule(baseInput);

    expect(schedule).toHaveLength(12);
    expect(schedule[0].installmentNumber).toBe(1);
    expect(schedule[11].installmentNumber).toBe(12);
    expect(schedule.at(-1)?.balanceAfterMinor).toBe(0);

    const totalPrincipal = schedule.reduce(
      (total, item) => total + item.principalMinor,
      0
    );

    expect(totalPrincipal).toBe(baseInput.principalMinor);
  });

  it("calcula intereses sobre el saldo pendiente", () => {
    const schedule = generateFrenchAmortizationSchedule(baseInput);

    // 18 % E.A. convertido a tasa efectiva mensual.
    expect(schedule[0].interestMinor).toBe(138_884);
    expect(schedule[1].interestMinor).toBeLessThan(
      schedule[0].interestMinor
    );
    expect(schedule[0].totalPaymentMinor).toBe(910_464);
  });

  it("distribuye el capital sin intereses cuando la tasa es cero", () => {
    const schedule = generateFrenchAmortizationSchedule({
      ...baseInput,
      principalMinor: 1_000,
      interestRateEa: "0",
      installmentCount: 3,
    });

    expect(schedule.map((item) => item.principalMinor)).toEqual([
      333, 333, 334,
    ]);
    expect(schedule.every((item) => item.interestMinor === 0)).toBe(true);
    expect(schedule.at(-1)?.balanceAfterMinor).toBe(0);
  });

  it("ajusta las fechas mensuales al último día válido del mes", () => {
    const schedule = generateFrenchAmortizationSchedule({
      ...baseInput,
      principalMinor: 12_000,
      interestRateEa: "0",
      installmentCount: 3,
      firstPaymentDate: new Date("2027-01-31T12:00:00.000Z"),
    });

    expect(schedule.map((item) => item.dueDate.toISOString().slice(0, 10)))
      .toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  });

  it("rechaza una tasa E.A. con formato inválido", () => {
    expect(() =>
      generateFrenchAmortizationSchedule({
        ...baseInput,
        interestRateEa: "-5",
      })
    ).toThrow("La tasa E.A. debe ser un porcentaje numérico válido.");
  });

  it("rechaza un capital que no sea un entero positivo seguro", () => {
    expect(() =>
      generateFrenchAmortizationSchedule({
        ...baseInput,
        principalMinor: 0,
      })
    ).toThrow("El capital debe ser un entero seguro mayor que cero.");
  });

  it("rechaza una fecha inválida", () => {
    expect(() =>
      generateFrenchAmortizationSchedule({
        ...baseInput,
        firstPaymentDate: new Date("fecha-invalida"),
      })
    ).toThrow("La fecha de la primera cuota no es válida.");
  });
});

describe("generateVariablePrincipalSchedule", () => {
  it("calcula intereses sobre el saldo inicial de cada periodo", () => {
    const schedule = generateVariablePrincipalSchedule({
      ...baseInput,
      principalMinor: 1_000_000,
      interestRateEa: "12",
      installmentCount: 3,
      principalPaymentsMinor: [300_000, 300_000, 400_000],
    });

    expect(schedule.map((item) => item.interestMinor)).toEqual([
      9_489, 6_642, 3_796,
    ]);
    expect(schedule.map((item) => item.balanceAfterMinor)).toEqual([
      700_000, 400_000, 0,
    ]);
    expect(schedule.at(-1)?.balanceAfterMinor).toBe(0);
  });

  it("rechaza un cronograma cuya suma de capital no coincide con el préstamo", () => {
    expect(() =>
      generateVariablePrincipalSchedule({
        ...baseInput,
        principalMinor: 1_000_000,
        installmentCount: 2,
        principalPaymentsMinor: [400_000, 500_000],
      })
    ).toThrow(
      "La suma de los abonos a capital debe coincidir con el capital inicial."
    );
  });

  it("rechaza una cantidad de abonos distinta al número de cuotas", () => {
    expect(() =>
      generateVariablePrincipalSchedule({
        ...baseInput,
        principalMinor: 1_000_000,
        installmentCount: 2,
        principalPaymentsMinor: [1_000_000],
      })
    ).toThrow(
      "Debes indicar un abono a capital para cada cuota del cronograma."
    );
  });

  it("rechaza abonos negativos o no enteros", () => {
    expect(() =>
      generateVariablePrincipalSchedule({
        ...baseInput,
        principalMinor: 1_000_000,
        installmentCount: 2,
        principalPaymentsMinor: [-1, 1_000_001],
      })
    ).toThrow(
      "Cada abono a capital debe ser un entero seguro no negativo."
    );
  });
});
