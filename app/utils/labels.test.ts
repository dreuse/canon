import { LabelGroup } from "@shared/types";
import stores from "~/stores";
import { matchLabels, titleRepeatsLabel } from "./labels";

describe("titleRepeatsLabel", () => {
  it.each([
    ["VPN: PRODAM-AM", "PRODAM-AM", true],
    ["Documentação técnica do Gestor", "documentacao tecnica", true],
    ["Guias de instalação", "Guia", false],
    ["Modelo de dados", "Banco de dados", false],
  ])("%s with label %s is %s", (title, name, expected) => {
    expect(titleRepeatsLabel(title, name)).toBe(expected);
  });
});

describe("matchLabels", () => {
  it.each([
    ["prodam", ["PRODAM-AM"]],
    ["prodam-am", ["PRODAM-AM"]],
    ["sead", ["SEAD-GO", "SEAD-PI"]],
    ["analise", ["Relatório de análise"]],
    ["dam", []],
    ["s", []],
    [undefined, []],
  ])("query %s", (query, expected) => {
    stores.labels.clear();
    ["PRODAM-AM", "SEAD-GO", "SEAD-PI", "Relatório de análise"].forEach(
      (name) => stores.labels.add({ id: name, name, group: LabelGroup.Client })
    );

    expect(
      matchLabels(stores.labels.orderedData, query).map((label) => label.name)
    ).toEqual(expected);
  });
});
