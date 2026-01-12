/**
 * LLM Provider Interface
 *
 * Defines a common interface for different LLM providers that can be used
 * to execute the recursive agent loop. This allows using Claude Code,
 * GitHub Copilot, or other providers interchangeably.
 */

import type { AgentExecutor } from '../iteration/loop.js';

/**
 * Supported LLM providers
 */
export type ProviderType = 'claude-code' | 'copilot' | 'openai' | 'custom';

/**
 * Provider configuration
 */
export interface ProviderConfig {
  /** Provider type */
  type: ProviderType;

  /** Model identifier (provider-specific) */
  model?: string;

  /** API key (for direct API providers like OpenAI) */
  apiKey?: string;

  /** API base URL (for custom endpoints) */
  apiBaseUrl?: string;

  /** Maximum tokens per request */
  maxTokens?: number;

  /** Temperature for generation */
  temperature?: number;
}

/**
 * LLM Provider interface
 *
 * All providers implement this interface to enable execution
 * of agent prompts. Providers can wrap IDE extensions (like
 * Copilot or Claude Code), direct APIs, or local models.
 */
export interface LLMProvider extends AgentExecutor {
  /** Provider type identifier */
  readonly type: ProviderType;

  /** Current model being used */
  readonly model: string;

  /**
   * Check if the provider is available/initialized
   */
  isAvailable(): Promise<boolean>;

  /**
   * Get estimated cost per request (in USD)
   */
  estimateCost(promptTokens: number, completionTokens: number): number;
}

/**
 * Provider that uses Claude Code's Task tool
 *
 * This is the default provider when running inside Claude Code.
 * It delegates to the Task tool to spawn sub-agents.
 */
export class ClaudeCodeProvider implements LLMProvider {
  readonly type: ProviderType = 'claude-code';
  readonly model: string;

  private taskInvoker: TaskToolInvoker;

  constructor(
    taskInvoker: TaskToolInvoker,
    model: string = 'claude-sonnet-4'
  ) {
    this.taskInvoker = taskInvoker;
    this.model = model;
  }

  async isAvailable(): Promise<boolean> {
    return this.taskInvoker !== undefined;
  }

  async execute(prompt: string, systemPrompt?: string): Promise<string> {
    const fullPrompt = systemPrompt
      ? `${systemPrompt}\n\n---\n\n${prompt}`
      : prompt;

    const description = this.extractDescription(prompt);

    return this.taskInvoker.invoke(
      fullPrompt,
      'general-purpose',
      description
    );
  }

  estimateCost(promptTokens: number, completionTokens: number): number {
    // Claude Sonnet 4 pricing (approximate)
    const inputCostPer1K = 0.003;
    const outputCostPer1K = 0.015;
    return (promptTokens / 1000) * inputCostPer1K +
           (completionTokens / 1000) * outputCostPer1K;
  }

  private extractDescription(prompt: string): string {
    const firstLine = prompt.split('\n')[0];
    return firstLine.length <= 50 ? firstLine : firstLine.substring(0, 47) + '...';
  }
}

/**
 * Task tool invoker interface (provided by Claude Code)
 */
export interface TaskToolInvoker {
  invoke(
    prompt: string,
    subagentType: string,
    description: string
  ): Promise<string>;
}

/**
 * Provider that uses GitHub Copilot via VS Code extension API
 *
 * This allows using GPT models (like gpt-codex-5.2) through Copilot,
 * which may have higher token limits for long-running tasks.
 */
export class CopilotProvider implements LLMProvider {
  readonly type: ProviderType = 'copilot';
  readonly model: string;

  private vscodeApi: VSCodeCopilotAPI | undefined;

  constructor(model: string = 'gpt-codex-5.2') {
    this.model = model;
  }

  /**
   * Initialize with VS Code Copilot API
   */
  initialize(api: VSCodeCopilotAPI): void {
    this.vscodeApi = api;
  }

  async isAvailable(): Promise<boolean> {
    if (!this.vscodeApi) {
      return false;
    }
    try {
      return await this.vscodeApi.isAuthenticated();
    } catch {
      return false;
    }
  }

  async execute(prompt: string, systemPrompt?: string): Promise<string> {
    if (!this.vscodeApi) {
      throw new Error('Copilot API not initialized. Call initialize() first.');
    }

    const messages: CopilotMessage[] = [];

    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }

    messages.push({ role: 'user', content: prompt });

    const response = await this.vscodeApi.chat({
      model: this.model,
      messages,
      maxTokens: 16000,
    });

    return response.content;
  }

  estimateCost(promptTokens: number, completionTokens: number): number {
    // Copilot has subscription pricing, but estimate based on underlying model
    // GPT-4 Turbo pricing (approximate)
    const inputCostPer1K = 0.01;
    const outputCostPer1K = 0.03;
    return (promptTokens / 1000) * inputCostPer1K +
           (completionTokens / 1000) * outputCostPer1K;
  }
}

/**
 * VS Code Copilot API interface
 *
 * This represents the Copilot extension API that would be accessed
 * through VS Code's extension API when running as an extension.
 */
export interface VSCodeCopilotAPI {
  /**
   * Check if user is authenticated with Copilot
   */
  isAuthenticated(): Promise<boolean>;

  /**
   * Send a chat completion request
   */
  chat(request: CopilotChatRequest): Promise<CopilotChatResponse>;
}

export interface CopilotChatRequest {
  model: string;
  messages: CopilotMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface CopilotMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CopilotChatResponse {
  content: string;
  finishReason: 'stop' | 'length' | 'error';
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
}

/**
 * Provider that calls OpenAI API directly
 *
 * Can be used with any OpenAI-compatible API, including Azure OpenAI.
 */
export class OpenAIProvider implements LLMProvider {
  readonly type: ProviderType = 'openai';
  readonly model: string;

  private apiKey: string;
  private baseUrl: string;

  constructor(config: {
    apiKey: string;
    model?: string;
    baseUrl?: string;
  }) {
    this.apiKey = config.apiKey;
    this.model = config.model || 'gpt-4-turbo-preview';
    this.baseUrl = config.baseUrl || 'https://api.openai.com/v1';
  }

  async isAvailable(): Promise<boolean> {
    return Boolean(this.apiKey);
  }

  async execute(prompt: string, systemPrompt?: string): Promise<string> {
    const messages: Array<{ role: string; content: string }> = [];

    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }

    messages.push({ role: 'user', content: prompt });

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages,
        max_tokens: 16000,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI API error: ${error}`);
    }

    const data = await response.json() as {
      choices: Array<{ message: { content: string } }>;
    };

    return data.choices[0]?.message?.content || '';
  }

  estimateCost(promptTokens: number, completionTokens: number): number {
    // GPT-4 Turbo pricing
    const inputCostPer1K = 0.01;
    const outputCostPer1K = 0.03;
    return (promptTokens / 1000) * inputCostPer1K +
           (completionTokens / 1000) * outputCostPer1K;
  }
}

/**
 * Simulated provider for testing
 */
export class SimulatedProvider implements LLMProvider {
  readonly type: ProviderType = 'custom';
  readonly model: string = 'simulated';

  private responseGenerator: (prompt: string) => Promise<string>;

  constructor(responseGenerator?: (prompt: string) => Promise<string>) {
    this.responseGenerator = responseGenerator || this.defaultGenerator;
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async execute(prompt: string, _systemPrompt?: string): Promise<string> {
    return this.responseGenerator(prompt);
  }

  estimateCost(): number {
    return 0;
  }

  private async defaultGenerator(prompt: string): Promise<string> {
    if (prompt.includes('decompose') || prompt.includes('sub-goals')) {
      return `
\`\`\`json
{
  "sub_goals": [
    {
      "id": "implementation",
      "description": "Implement the requested feature",
      "agent": "implementer",
      "dependencies": [],
      "status": "pending"
    }
  ],
  "approach": "Direct implementation"
}
\`\`\`
`;
    }

    if (prompt.includes('Progress Evaluation') || prompt.includes('evaluate')) {
      return `
\`\`\`json
{
  "progress_percent": 100,
  "is_complete": true,
  "should_continue": false,
  "rationale": "Task completed",
  "next_focus": "",
  "simplification_opportunities": []
}
\`\`\`
`;
    }

    return 'Task completed successfully.';
  }
}

/**
 * Create a provider based on configuration
 */
export function createProvider(
  config: ProviderConfig,
  taskInvoker?: TaskToolInvoker,
  copilotApi?: VSCodeCopilotAPI
): LLMProvider {
  switch (config.type) {
    case 'claude-code':
      if (!taskInvoker) {
        throw new Error('Claude Code provider requires a TaskToolInvoker');
      }
      return new ClaudeCodeProvider(taskInvoker, config.model);

    case 'copilot':
      const copilot = new CopilotProvider(config.model || 'gpt-codex-5.2');
      if (copilotApi) {
        copilot.initialize(copilotApi);
      }
      return copilot;

    case 'openai':
      if (!config.apiKey) {
        throw new Error('OpenAI provider requires an API key');
      }
      return new OpenAIProvider({
        apiKey: config.apiKey,
        model: config.model,
        baseUrl: config.apiBaseUrl,
      });

    case 'custom':
      return new SimulatedProvider();

    default:
      throw new Error(`Unknown provider type: ${config.type}`);
  }
}

/**
 * Auto-detect and create the best available provider
 */
export async function autoDetectProvider(
  taskInvoker?: TaskToolInvoker,
  copilotApi?: VSCodeCopilotAPI,
  preferredType?: ProviderType
): Promise<LLMProvider> {
  // If preferred type specified, try that first
  if (preferredType) {
    const provider = createProvider(
      { type: preferredType },
      taskInvoker,
      copilotApi
    );
    if (await provider.isAvailable()) {
      return provider;
    }
  }

  // Try Claude Code first (native integration)
  if (taskInvoker) {
    const claudeProvider = new ClaudeCodeProvider(taskInvoker);
    if (await claudeProvider.isAvailable()) {
      return claudeProvider;
    }
  }

  // Try Copilot next
  if (copilotApi) {
    const copilotProvider = new CopilotProvider();
    copilotProvider.initialize(copilotApi);
    if (await copilotProvider.isAvailable()) {
      return copilotProvider;
    }
  }

  // Try OpenAI if API key in environment
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    const openaiProvider = new OpenAIProvider({ apiKey: openaiKey });
    if (await openaiProvider.isAvailable()) {
      return openaiProvider;
    }
  }

  // Fall back to simulated
  console.warn('No LLM provider available, using simulated provider for testing');
  return new SimulatedProvider();
}
