import { observable } from "mobx";
import type { LabelGroup } from "@shared/types";
import Model from "./base/Model";
import Field from "./decorators/Field";

/** A name that admins manage, used to describe documents and collections. */
class Label extends Model {
  static modelName = "Label";

  constructor(fields: Record<string, unknown>, store: Model["store"]) {
    super(fields, store);
    this.initialize(fields);
  }

  /** The name of the label. */
  @Field
  @observable
  name: string;

  /** The kind of label. */
  @Field
  @observable
  group: LabelGroup;
}

export default Label;
