import Exceptions.Assume
namespace Dep.Assumption.Cycles
variable {n k : Nat}

-- What one member contributes to failure when every recursive call is taken to be silent.
def own (g : Defs n k) (i : Fin k) (cap : Env n) : Bool :=
  Effects.eval (pad cap) (fun _ => false) ((g i).lower .failure)

-- A component of any shape in which no member has a source of its own cannot fail.
theorem noSource (g : Defs n k) (cap : Env n) (h : ∀ i, own g i cap = false) (i : Fin k) :
    report g (.recur i) .failure cap = false := by
  have up := principal g .failure cap (fun _ => false) (fun j e => by
    have := h j; unfold own at this; rw [this] at e; exact e) i
  exact Bool.eq_false_iff.mpr (fun e => absurd (up e) (by decide))

-- So `assume` around any recursive call in it has nothing to discharge.
theorem refused (g : Defs n k) (cap : Env n) (h : ∀ i, own g i cap = false) (i : Fin k) :
    ¬ report g (.recur i) .failure cap := by
  rw [noSource g cap h i]; decide

-- again(n) = if n == 0 then () else assume again^(n - 1). Outside `recursive`, which needs
-- the whole member to be the protected call.
def again : Defs 0 1 := fun _ => .either (.prim ⟨[],.done⟩) (guarded (.recur 0))
theorem againRefused (cap : Env 0) : ¬ report again (.recur 0) .failure cap :=
  refused again cap (fun _ => by simp [own,again,guarded,Body.lower,Effects.eval,Obs.bit]) 0

-- a = () or assume b^(), b = a(). The cycle crosses two members.
def pair : Defs 0 2 := fun i => if i = 0
  then .either (.prim ⟨[],.done⟩) (guarded (.recur 1)) else .recur 0
theorem pairRefused (cap : Env 0) (i : Fin 2) : ¬ report pair (.recur i) .failure cap :=
  refused pair cap (fun j => by
    by_cases h : j = 0 <;> simp [own,pair,h,guarded,Body.lower,Effects.eval,Obs.bit]) i

-- Whatever contract the enclosing function has, `assume` asks nothing of a callback's failure
-- and exactly what the bare body asks of its world effect.
theorem oneAxis (g : Defs n k) (p : Body n k) (contract : Rule n) :
    Below (report g (guarded p) .failure) contract ∧
    (Below (report g (guarded p) .world) contract ↔ Below (report g p .world) contract) := by
  constructor
  · intro x h; rw [noSecond] at h; contradiction
  · have e : report g (guarded p) .world = report g p .world := by
      funext x; simp [report,guarded,Body.lower,Effects.eval,Obs.bit]
    rw [e]
end Dep.Assumption.Cycles
