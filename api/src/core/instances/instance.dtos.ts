export class CreateInstanceDto {
  workspaceId!: string;
  kind!: string;
  settings?: Record<string, unknown>;
}

export class PatchInstanceSettingsDto {
  settings!: Record<string, unknown>;
}

export class PatchInstanceProfileDto {
  profile!: Record<string, unknown>;
}