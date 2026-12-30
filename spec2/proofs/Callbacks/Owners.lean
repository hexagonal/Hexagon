import Callbacks.Signals
namespace CallStudy
namespace Owners
open Spine Visible Principal Simple
-- A finite owner graph for shared inputs, already known to need concrete
-- choices. Use the existing actual-request rule. Each postponed check
-- sees the owner's single choice and can only validate or reject it.
variable {n : Nat}
structure Job (n : Nat) where
  graph : Graph n
  site : X n → Expr
  target : X n → Option T
  eqs : X n → T → Equations
  predicates : X n → T → Goals
  surface : X n → T → Shape

variable (j : Job n)
def infer : Option (Shape × Goals) := do
  let x ← Simple.run j.graph
  let u ← Spine.run j.graph.stored (j.site x) (j.target x)
  match solve (j.eqs x u) with
  | .impossible _ => none
  | .ok σ _ _ => some (act σ (j.surface x u), send σ (j.predicates x u))
def legal (C : Theory) (t : Shape) :=
  ∃ x u σ, Schemes.canonical j.graph x ∧
    Signals.admits j.graph.stored (j.site x) (j.target x) u ∧
    solves σ (j.eqs x u) ∧ honors C σ (j.predicates x u) ∧
    act σ (j.surface x u) = t

theorem principal (C : Theory) (t : Shape) :
    legal j C t ↔ ∃ s, infer j = some s ∧ realizes C s t := by
  unfold legal infer
  simp only [← Schemes.result,← Signals.exact]
  cases Simple.run j.graph with
  | none => simp
  | some x =>
    simp only [Option.some.injEq,exists_and_left,exists_eq_left',bind,Option.bind_some]
    cases Spine.run j.graph.stored (j.site x) (j.target x) with
    | none => simp
    | some u =>
      simp only [Option.some.injEq,exists_eq_left',Option.bind_some]
      cases solve (j.eqs x u) with
      | impossible bad =>
        simp only [reduceCtorEq,false_and,not_exists,exists_false,iff_false]
        intro σ h
        exact bad σ h.1
      | ok σ h k =>
        simp only [Option.some.injEq,exists_eq_left',Principal.realizes,Principal.transport]
        constructor
        · rintro ⟨ρ,v,f,rfl⟩
          have q : act ρ ∘ σ = ρ := funext (k ρ v)
          exact ⟨ρ,by rwa [q],by rw [←comp,q]⟩
        · rintro ⟨δ,v,rfl⟩
          exact ⟨_,specialised h δ,v,comp ..⟩

theorem noRetry {x : X n} (h : Schemes.canonical j.graph x)
    (bad : Spine.run j.graph.stored (j.site x) (j.target x) = none) :
    infer j = none := by
  simp [infer, (Schemes.result ..).mpr h,bad]

-- A carried input receives an actual request iff there is a path of
-- still-live edges. Finalised values have no edge back to their former
-- producers. A callee's exact commitments remain local to its own use.
theorem narrowest (g : Graph n) (i : Fin n) (k : Nat) :
    pin g i = some k ↔ g.input i = true ∧
      (∃ r, Paths.path g.edges i r ∧ k ∈ g.ask r) ∧
      ∀ r, Paths.path g.edges i r → ∀ v ∈ g.ask r, k ≤ v := by
  rw [picked,mem]
  constructor
  · rintro ⟨a,b,h⟩
    exact ⟨a,b,fun r p v m => h v ((mem ..).mpr ⟨r,p,m⟩)⟩
  · rintro ⟨a,b,h⟩
    refine ⟨a,b,fun v m => ?_⟩
    obtain ⟨r,p,w⟩ := (mem ..).mp m
    exact h r p v w

theorem cannotChange {x y : X n} {g : Graph n} (h : Schemes.canonical g x)
    (k : Schemes.canonical g y) : x = y :=
  Option.some.inj (((Schemes.result ..).mpr h).symm.trans ((Schemes.result ..).mpr k))

theorem noDepthCutoff (s : Bool) (d : Option T) (e : Expr) (n : Nat) (t : T) :
    Signals.admits s (chain n e) d t ↔ Signals.admits s e d t := by
  rw [← Signals.exact,← Signals.exact]
  simp only [Spine.run,arbitraryDepth]
end Owners
end CallStudy
