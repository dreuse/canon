import { Label, Team, User } from "@server/models";
import { allow } from "./cancan";
import { and, isTeamAdmin, isTeamModel } from "./utils";

allow(User, "createLabel", Team, isTeamAdmin);

allow(User, "listLabels", Team, (actor, team) =>
  and(isTeamModel(actor, team), !actor.isGuest)
);

allow(User, "read", Label, (actor, label) =>
  and(isTeamModel(actor, label), !actor.isGuest)
);

allow(User, ["update", "delete"], Label, isTeamAdmin);
