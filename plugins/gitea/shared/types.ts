declare module "@shared/types" {
  interface EmbedIntegrationSettings {
    gitea?: {
      url: string;
      installation?: {
        id: number;
        account: { id: number; name: string; avatarUrl: string };
      };
    };
  }
}

/** The organizations and repositories that a bot can be given access to. */
export interface GiteaBotAccess {
  organizations: string[];
  repositories: string[];
}
