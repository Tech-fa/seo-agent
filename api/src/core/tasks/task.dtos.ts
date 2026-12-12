export class CreateTaskDto {
  kind!: string;
  slug!: string;
  name!: string;
  group?: string;
  instructions!: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: Record<string, unknown>;
  enabled?: boolean;
}

export class PatchTaskDto {
  name?: string;
  group?: string;
  instructions?: string;
  doneLooksLike?: string;
  allowedTools?: string[];
  limits?: Record<string, unknown>;
  enabled?: boolean;
}