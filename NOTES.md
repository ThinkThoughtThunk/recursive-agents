# Followups

## My notes
- How does the k-line tagging work: should k-lines be tagged with the "agent" like the way Minsky describes it, or its contents? Maybe it should be the agent, so other future agents which are similar will know to use it. Semantic relevance should be used on the active_agent tags first.

## Implementation changes
- "tags" should be merged with "concepts". the current approach of memorizing information and linking k-lines is too complex, and we should find ways to simplify it.

The k-line implementation should more closely match the architecture described in Minsky's K-lines: A theory of memory at (https://apps.dtic.mil/sti/tr/pdf/ADA078116.pdf).
- Split somehow between "k-lines" and "k-nodes": perhaps each k-node would have a fact (or facts?), specific to the active_agents. the index would contain k-lines which point to the k-nodes and track the active_agents for each node, along with tags
- minsky's k-lines make heavy use of hierarchy, with lower-level agents changing more frequently, and agents make use of sub-agents which may be elevated to higher level agents during cognitive growth. how can this be modeled with k-lines/k-nodes?
- Minsky: simplified view: when an event is "memorable," two things happen: 
  1) k-node assignment: a new agent (a k-node) is created and linked to the goal
  2) k-line attachment: each k-node has a k-line, a wire connecting to every other agent in the agent problem pyramid. the act of "memorizing" causes the k-line to attach to every currently active agent

- level-band principle (basic, too simplified. see LEVEL BAND PRINCIPLE below for final description): the k-node should not actually attach to EVERY active agent, but only those in an intermediate band of levels based on the agent problem pyramid
  1) lower band-limit the k-line must not reach agents at levels far below PK, for it would conceal the real details of the present problem
  2) upper band-limit: the k-line should not reach up close to the level of PK itself, for it would make us hallucinate that the present problem is already solved and impose the details of the old problem too strongly
- In other words, 

LEVEL BAND PRINCIPLE: K-line should span only a band of levels somewhere below that of PK, leaving it free to (I) exploit higher level agents appropriate to current goals and (II) be sensitive to current contigencies as perceived at lower levels.


K-RECURSION PRINCIPLE
Whenever you solve a problem, you exploit memories from the past. So we can assume that when the memorable event EK occurred, this itself was in large part due to activation of some already-existing K-lines. *Therefore it will suffice to attach the new K-line AK to just the currently-active K-nodes!*
We do not connect AK to all the K-nodes active during EK, but only to those In accord with the Level-Band Principle!

However, if k-lines contact only other k-nodes, there can be no ultimate contact with the P-pyramid: the pyramid has to start somewhere, so we envision that K-agents lie anatomically near the P-agents of corresponding levels. Then it is easy for K-lines to contact either P- or K- agents. 

THE KNOWLEDGE TREE
The K-nodes grow into a structure whose connections mirror those of the P-pyramid, except that information flows goes the other way. P-nodes activate units above them, K-nodes activate units below them. Thus forms a K-pyramid, lying closely against the P-pyramid, each with convenient access to the level bands of the other.