import Foundations.Defaults.Examples
import Foundations.Exports

namespace LocalDefaults.Publication
open Examples
def startGoals : List Goal := [(ordinary,"Show")]
def publicScope : Scope := {localOnly with roots := [0]}

-- Use the resolved requirements from local defaulting.
def start : ExportCheck.Binding :=
  ⟨false, true, false, needsEvidence db startGoals,
   fun _ => Sharing.variance true (.opt .hole)⟩

-- Both the free variables in the value type and those in the published
-- requirements must be covered. The earlier 'finish' only did the latter
-- relative to the presumed available roots.
def checked (s : Scope) (b : ExportCheck.Binding) (fixed candidates : List Nat)
    (gs : List Goal) : Option (List Goal) := do
  let out ← finish s db gs
  let exposed := s.roots ++ out.flatMap fun g => ids g.1
  if ExportCheck.accepts b fixed candidates exposed s.deps then some out else none

#guard evaluated db startGoals 0 false (.opt .hole) == .shared
#guard finish publicScope db startGoals == some startGoals
#guard checked publicScope start [] [0] startGoals == none
#guard checked publicScope start [0] [0] startGoals == some startGoals
#guard checked settingsScope {start with finished := true, functionType := true}
  [] [0] edited == some exported

theorem checkFirst {s b fixed candidates gs out}
    (ok : checked s b fixed candidates gs = some out) :
    finish s db gs = some out ∧
    ExportCheck.accepts b fixed candidates (s.roots ++ out.flatMap fun g => ids g.1) s.deps = true := by
  unfold checked at ok
  cases e : finish s db gs <;> simp [e] at ok
  obtain ⟨valid,rfl⟩ := ok
  exact ⟨rfl,valid⟩
end LocalDefaults.Publication
