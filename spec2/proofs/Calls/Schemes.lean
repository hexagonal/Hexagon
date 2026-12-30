import Calls.Simple
import Calls.Principal
namespace CallStudy
namespace Schemes
open Simple Friendly Principal Visible
variable {n : Nat} (g : Graph n)
-- A declarative condition that does not refer to the algorithm.
def canonical (x : X n) := anchored g x ∧ ∀ y, anchored g y → ∀ i, view g.stored (x i) (y i)
theorem result (x : X n) : run g = some x ↔ canonical g x := by
  constructor
  · unfold run
    split
    · intro h; cases h
      exact ⟨(criterion ..).mp ‹_›,fun _ m => least g ((criterion ..).mpr m)⟩
    · simp
  · rintro ⟨m,k⟩
    have p := (criterion ..).mpr m
    have q := realizes g p
    have e : out g = x := funext fun i =>
      Friendly.antisymm (least g p i) (k _ ((criterion ..).mp q) i)
    unfold run
    rw [ite_eq_left q,e]
theorem stable (f : Graph n) (s : g.stored = f.stored)
    (same : ∀ x, anchored g x ↔ anchored f x) : run g = run f := by
  apply Option.ext
  intro x
  simp only [result,canonical,s,same]
theorem anyOrder (f : Graph n) (s : g.stored = f.stored)
    (edges : ∀ e, e ∈ g.edges ↔ e ∈ f.edges)
    (low : ∀ i k, k ∈ g.low i ↔ k ∈ f.low i)
    (ask : ∀ i k, k ∈ g.ask i ↔ k ∈ f.ask i)
    (port : g.input = f.input) : run g = run f := by
  have u : ∀ i k, k ∈ uses g i ↔ k ∈ uses f i := by
    intro i k; simp only [mem,Paths.equivalent edges,ask]
  have b : ∀ i, uses g i ≠ [] ↔ uses f i ≠ [] := by
    intro i
    have nn (xs : List Nat) : xs ≠ [] ↔ ∃ k, k ∈ xs := by cases xs <;> simp
    simp only [nn,u]
  apply stable g f s
  intro x
  simp only [anchored,fits,edges,low,ask,s,u,b,port]

-- The graph owns the concrete positions. Exact equations and predicates
-- on arbitrary remaining type shapes are downstream of this decision.
variable (eqs : X n → Equations) (needs : X n → Goals) (face : X n → Shape)
def infer : Option (Shape × Goals) :=
  (run g).bind fun x =>
    match solve (eqs x) with
    | .impossible _ => none
    | .ok σ _ _ => some (act σ (face x),send σ (needs x))
def admits (C : Theory) (t : Shape) :=
  ∃ x σ, canonical g x ∧ solves σ (eqs x) ∧ honors C σ (needs x) ∧ act σ (face x) = t
theorem principal (C : Theory) (t : Shape) :
    admits g eqs needs face C t ↔ ∃ s, infer g eqs needs face = some s ∧ Principal.realizes C s t := by
  unfold infer admits
  simp only [← result]
  cases run g with
  | none => simp
  | some x =>
    simp only [Option.bind_some,Option.some.injEq,exists_and_left]
    cases solve (eqs x) with
    | impossible bad =>
      simp only [reduceCtorEq,false_and,exists_false,iff_false]; grind
    | ok σ good most =>
      simp only [Option.some.injEq,exists_eq_left',Principal.realizes,Principal.transport]
      constructor
      · rintro ⟨ρ,v,c,rfl⟩
        have f : act ρ ∘ σ = ρ := funext (most ρ v)
        exact ⟨ρ,by rwa [f],by rw [← comp,f]⟩
      · rintro ⟨δ,u,rfl⟩
        exact ⟨_,specialised good δ,u,comp _ _ _⟩
end Schemes
end CallStudy
