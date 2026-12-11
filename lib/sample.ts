export const SAMPLE = `# Sample plan 
parameters:
  - name: topic
    schema:
      type: string
      default: butterflies
  - name: max_results
    schema:
      type: integer
      default: 5
sessions:
  gather_a:
    prompt: Research {{ .params.topic }} (up to {{ .params.max_results }} items) and answer using the schema
  gather_b:
    prompt: Research the habitat of {{ .params.topic }} in {{ .params.region }}
  summarize:
    context: true
    prompt: Summarize what was found
    dependsOn:
      - session: gather_a
      - session: gather_b
  expand:
    prompt: Expand each key point
    iterateOn: context.keyPoints
    dependsOn:
      - session: summarize
        expression: len(context.summary) > 0
  extras:
    prompt: Only runs if animal3 exists
    dependsOn:
      - session: gather_a
        expression: '"animal3" in context'
schema:
  type: object
  properties:
    findings: { type: string, x-session: gather_a }
    habitat: { type: string, x-session: gather_b }
    summary: { type: string, x-session: summarize }
    details: { type: array, x-session: expand }
`;

export const SAMPLE_FML = `parameter("topic", type=string, default="butterflies")

session("gather_a") {
    - Research {{ .params.topic }} and answer using the schema.
    schema {
        findings: string
    }
}

session("gather_b") {
    - Research the habitat of {{ .params.topic }}.
    schema {
        habitat: string
    }
}

session("summarize", after="gather_a") {
    context true
    - Summarize what was found.
    schema {
        summary: string
    }
}
`;
