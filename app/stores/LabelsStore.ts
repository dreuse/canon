import { computed, override } from "mobx";
import { LabelGroup } from "@shared/types";
import naturalSort from "@shared/utils/naturalSort";
import Label from "~/models/Label";
import { CoalescedFetch } from "~/models/base/CoalescedFetch";
import type RootStore from "./RootStore";
import Store, { RPCAction } from "./base/Store";

const GROUP_ORDER = Object.values(LabelGroup);

export default class LabelsStore extends Store<Label> {
  actions = [
    RPCAction.List,
    RPCAction.Create,
    RPCAction.Update,
    RPCAction.Delete,
  ];

  constructor(rootStore: RootStore) {
    super(rootStore, Label);
  }

  /** Every label by group, in the order that groups are shown. */
  @computed
  get byGroup(): Map<LabelGroup, Label[]> {
    const labels = naturalSort(Array.from(this.data.values()), "name");
    return new Map(
      GROUP_ORDER.map((group) => [
        group,
        labels.filter((label) => label.group === group),
      ])
    );
  }

  @override
  get orderedData(): Label[] {
    return Array.from(this.byGroup.values()).flat();
  }

  /**
   * Find labels by id, in display order. Unknown ids, such as those of deleted
   * labels, are left out.
   *
   * @param ids the ids of the labels.
   * @returns the labels.
   */
  resolve(ids: string[]): Label[] {
    if (ids.length === 0) {
      return [];
    }
    return this.orderedData.filter((label) => ids.includes(label.id));
  }

  /**
   * Load every label once. Calls made while a request is running share it.
   *
   * @returns a promise that resolves when the labels are in the store.
   */
  load = () =>
    this.listFetch.run(async () => {
      await this.fetchAllIfNeeded();
    });

  private listFetch = new CoalescedFetch();
}
