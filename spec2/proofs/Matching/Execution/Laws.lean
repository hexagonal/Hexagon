import Matching.Execution.Source

namespace Ordered
variable {V S E R : Type}

-- Irrefutability means no normal rejection, even if no value returns.
def CannotMiss (w : World V) (x : V) (p : Pat V) : Prop :=
  ∀ env, tryPat w x env p ≠ .done none

theorem viewCannotMiss (w : World V) (x : V) (id : Nat) (p : Pat V)
    (covers : ∀ y, w.view id x = .done y → CannotMiss w y p) :
    CannotMiss w x (.via id p) := by
  intro env
  cases h : w.view id x with
  | done y => simpa only [tryPat,h,Views.thenDo] using covers y h env
  | _ => simp [tryPat,h,Views.thenDo]

theorem bothCannotMiss {w : World V} {x : V} {a b : Pat V}
    (ha : CannotMiss w x a) (hb : CannotMiss w x b) :
    CannotMiss w x (.both a b) := by
  intro env
  simp only [tryPat]
  cases h : tryPat w x env a with
  | done e =>
    cases e with
    | none => exact False.elim (ha env h)
    | some env' => exact hb env'
  | _ => simp [Views.thenDo]

-- A pattern that produces no bindings must still force its view.
theorem wildcardDemand (w : World V) (x : V) (id : Nat) (env : Env V) :
    tryPat w x env (.via id .wild) =
    Views.thenDo (w.view id x) (fun _ => .done (some env)) := by
  simp [tryPat]

theorem acceptedAlternative (w : World V) (x : V) (env found : Env V)
    (a b : Pat V) (h : tryPat w x env a = .done (some found)) :
    tryPat w x env (.alt a b) = .done (some found) := by
  simp [tryPat,h,Views.thenDo]

theorem committed (w : World V) (last : S → Action S E R) (s : S)
    (a : Arm V S E R) (as : List (Arm V S E R)) (env : Env V)
    (hp : tryPat w w.root [] a.pat = .done (some env))
    (hg : (a.guard env s).result = .ok true) :
    observe (execute w last (a::as) s) =
    sequence (a.guard env s).events (a.body env (a.guard env s).state) := by
  simp [correct,source,hp,resume,runGuard,hg]

-- One guard after the first successful alternative. Even when false
-- it keeps its events and state. Later alternatives of this arm vanish.
theorem falseAfterChoice (w : World V) (last : S → Action S E R) (s : S)
    (a : Arm V S E R) (as : List (Arm V S E R)) (env : Env V)
    (left right : Pat V) (shape : a.pat = .alt left right)
    (hp : tryPat w w.root [] left = .done (some env))
    (hg : (a.guard env s).result = .ok false) :
    observe (execute w last (a::as) s) =
    sequence (a.guard env s).events (source w last as (a.guard env s).state) := by
  rw [correct,source,shape,acceptedAlternative _ _ _ _ _ _ hp]
  simp [resume,runGuard,hg]

theorem noGuardOnMiss (w : World V) (last : S → Action S E R) (s : S)
    (a : Arm V S E R) (as : List (Arm V S E R))
    (hp : tryPat w w.root [] a.pat = .done none) :
    observe (execute w last (a::as) s) = source w last as s := by
  rw [correct,source,hp]
  rfl

-- A view can block even when there is a later catch-all.
theorem firstFault (w : World V) (last : S → Action S E R) (s : S)
    (a : Arm V S E R) (as : List (Arm V S E R)) (id : Nat)
    (hp : tryPat w w.root [] a.pat = .fault id) :
    observe (execute w last (a::as) s) = ⟨[],s,.fault id⟩ := by
  rw [correct,source,hp]
  rfl

theorem firstDiverges (w : World V) (last : S → Action S E R) (s : S)
    (a : Arm V S E R) (as : List (Arm V S E R))
    (hp : tryPat w w.root [] a.pat = .diverges) :
    observe (execute w last (a::as) s) = ⟨[],s,.diverges⟩ := by
  rw [correct,source,hp]
  rfl

end Ordered
