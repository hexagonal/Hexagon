import Calls.Inheritance
import Calls.Schemes
namespace CallStudy
namespace Choice
open Inheritance Simple Friendly Visible

-- g is a component already eligible for concrete exact selection. It uses
-- one view order throughout. Its inputs, pins and use sites are unchanged.
variable {m n : Nat} (p : Public m) (g : Graph n) (s : Fin n → Face m)
def restrict : Graph n := {g with low := fun i => rank p (s i) :: g.low i}
def admissible (x : X n) := anchored g x ∧ ∀ i, arithmetic p (s i) (x i)
theorem compile (x : X n) :
    anchored (restrict p g s) x ↔ admissible p g s x := by
  constructor
  · rintro ⟨⟨cap,l,u,e⟩,pin⟩
    exact ⟨⟨⟨cap,fun i k h => l i k (List.mem_cons_of_mem _ h),u,e⟩,pin⟩,
      fun i => (rankView ..).mp (l i _ List.mem_cons_self)⟩
  · rintro ⟨⟨⟨cap,l,u,e⟩,pin⟩,a⟩
    refine ⟨⟨cap,?_,u,e⟩,pin⟩
    intro i k h
    rcases List.mem_cons.mp h with rfl|b
    · exact (rankView ..).mpr (a i)
    · exact l i k b
def selected (x : X n) := admissible p g s x ∧
  ∀ y, admissible p g s y → ∀ i, view g.stored (x i) (y i)
def choose := Simple.run (restrict p g s)
theorem leastChoice (x : X n) :
    choose p g s = some x ↔ selected p g s x := by
  rw [choose,Schemes.result]
  simp only [Schemes.canonical,selected,compile]; rfl
theorem complete : choose p g s ≠ none ↔ ∃ x, admissible p g s x := by
  simp only [choose,Simple.complete,compile]
theorem noSolution : choose p g s = none ↔ ¬ ∃ x, admissible p g s x := by
  simp [← complete]
theorem sameChoice {t : Fin n → Face m}
    (h : ∀ i, rank p (s i) = rank p (t i)) :
    choose p g s = choose p g t := by simp [choose,restrict,h]
theorem ordered (f : Graph n) (t : Fin n → Face m) (a : g.stored = f.stored)
    (b : ∀ e, e ∈ g.edges ↔ e ∈ f.edges)
    (c : ∀ i k, k ∈ g.low i ↔ k ∈ f.low i)
    (d : ∀ i k, k ∈ g.ask i ↔ k ∈ f.ask i)
    (e : g.input = f.input) (h : ∀ i, same p (s i) (t i)) :
    choose p g s = choose p f t := by
  refine Schemes.anyOrder (restrict p g s) (restrict p f t) a b ?_ d e
  intro i k
  simp only [restrict,List.mem_cons,sameRank p (h i),c]

-- Unavailable evidence is terminal. Test the public roots, including user
-- requirements whose only numerical effect came from an inherited base.
abbrev World (m : Nat) := Nat → Fin m → Bool
def check (w : World m) : Option (X n) :=
  (choose p g s).filter fun x =>
    (List.finRange n).all fun i => (s i).all (w (x i))
theorem acceptance (w : World m) (x : X n) :
    check p g s w = some x ↔
    selected p g s x ∧ ∀ i, contains (s i) (fun a => w (x i) a = true) := by
  simp only [check,← leastChoice,contains]
  cases choose p g s <;> simp [Option.filter,List.all_eq_true] <;> grind
theorem extension {w v : World m} (inc : ∀ k a, w k a → v k a)
    {x : X n} (h : check p g s w = some x) : check p g s v = some x := by
  obtain ⟨a,b⟩ := (acceptance ..).mp h
  exact (acceptance ..).mpr ⟨a,fun i j e => inc _ _ (b i j e)⟩
theorem noRetarget (w v : World m) {x y : X n}
    (h : check p g s w = some x) (k : check p g s v = some y) : x = y := by
  have a := (leastChoice ..).mpr ((acceptance ..).mp h).1
  have b := (leastChoice ..).mpr ((acceptance ..).mp k).1
  exact Option.some.inj (a.symm.trans b)
theorem forward {t : Fin n → Face m} (h : ∀ i, same p (s i) (t i))
    (w : World m) (base : ∀ k, closed p (fun a => w k a = true)) :
    check p g s w = check p g t w := by
  apply Option.ext
  intro x
  simp only [acceptance,← leastChoice,sameChoice p g s (fun i => sameRank p (h i)),
    h _ _ (base _)]

-- After numeric choice, transport all remaining equations and predicates
-- to the ordinary most general unifier. Demands can depend on the choice.
theorem principal (eqs : X n → Equations) (needs : X n → Principal.Goals)
    (face : X n → Shape) (C : Principal.Theory) (t : Shape) :
    (∃ x σ, selected p g s x ∧ solves σ (eqs x) ∧
      Principal.honors C σ (needs x) ∧ act σ (face x) = t) ↔
    ∃ a, Schemes.infer (restrict p g s) eqs needs face = some a ∧
      Principal.realizes C a t := by
  rw [← Schemes.principal]
  simp only [Schemes.admits,← leastChoice,← Schemes.result,choose]
-- Require successful evidence for every already concrete position.
-- Residual qualifications remain polymorphic, with caller-supplied evidence.
def publish (w : World m) (eqs : X n → Equations) (needs : X n → Principal.Goals)
    (face : X n → Shape) : Option (Shape × Principal.Goals) :=
  (check p g s w).bind fun _ => Schemes.infer (restrict p g s) eqs needs face

theorem checkedPrincipal (w : World m) (eqs : X n → Equations)
    (needs : X n → Principal.Goals) (face : X n → Shape) (C : Principal.Theory)
    (t : Shape) :
    (∃ x σ, selected p g s x ∧ (∀ i, contains (s i) (fun a => w (x i) a = true)) ∧
      solves σ (eqs x) ∧ Principal.honors C σ (needs x) ∧ act σ (face x) = t) ↔
    ∃ a, publish p g s w eqs needs face = some a ∧ Principal.realizes C a t := by
  unfold publish
  constructor
  · rintro ⟨x,σ,u,e,m,d,h⟩
    rw [(acceptance ..).mpr ⟨u,e⟩,Option.bind_some]
    exact (principal ..).mp ⟨x,σ,u,m,d,h⟩
  · cases b : check p g s w with
    | none => simp
    | some y =>
      rw [Option.bind_some]
      intro f
      obtain ⟨x,σ,u,m,d,h⟩ := (principal ..).mpr f
      have a := (leastChoice ..).mpr u
      have c := (leastChoice ..).mpr ((acceptance ..).mp b).1
      have sameXY := Option.some.inj (a.symm.trans c)
      subst y
      exact ⟨x,σ,u,((acceptance ..).mp b).2,m,d,h⟩

theorem unchanged {w v : World m} (inc : ∀ k a, w k a → v k a)
    (eqs : X n → Equations) (needs : X n → Principal.Goals) (face : X n → Shape)
    (a : Shape × Principal.Goals) (h : publish p g s w eqs needs face = some a) :
    publish p g s v eqs needs face = some a := by
  unfold publish at *
  cases e : check p g s w with
  | none => simp [e] at h
  | some x => rw [extension p g s inc e,← e]; exact h
end Choice
end CallStudy
