export class CreateWorkspaceDto {
  path!: string;
}

export class UpdateWorkspaceSettingsDto {
  name?: string;
  publishBranch?: string;
  buildCommand?: string;
}