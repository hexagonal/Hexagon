import Implied.Determination
namespace ConstraintStudy
namespace Composition
open CT CT.T Contexts Determination

-- Raw substitution preserves projection nodes, even under a constructor
-- whose instance ignores its argument.
def raw (σ : Sub) : T → T
  | v i => σ i
  | con h => con h
  | ap f a => ap (raw σ f) (raw σ a)
  | proj p s => proj p (raw σ s)

theorem fold (d : DB) (ρ σ : Sub) (s : T) :
    run d ρ (raw σ s) = run d (run d ρ ∘ σ) s := by
  induction s <;> simp_all [run,raw]

abbrev Test := Event → Prop
def pass (w : World) (test : Test) (ρ : Sub) (gs : Goals) :=
  ∀ e ∈ atUse w ρ gs, test e

theorem both (w : World) (test : Test) (ρ : Sub) (xs ys : Goals) :
    pass w test ρ (xs ++ ys) ↔ pass w test ρ xs ∧ pass w test ρ ys := by
  simp [pass,atUse,List.flatMap_append,or_imp,forall_and]

theorem guardSub (w : World) (test : Test) (ρ σ : Sub) (t : T) :
    pass w test ρ (guards w (raw σ t)) ↔
      pass w test (run w.fam ρ ∘ σ) (guards w t) ∧
      ∀ i ∈ names t, pass w test ρ (guards w (σ i)) := by
  induction t with
  | v | con => simp [guards,raw,names,pass,atUse]
  | ap f a ih ik =>
    simp only [raw,guards,both,ih,ik,names,List.mem_append]
    grind
  | proj p s ih =>
    have he : pass w test ρ [(raw σ s,w.owner p)] ↔
        pass w test (run w.fam ρ ∘ σ) [(s,w.owner p)] := by
      simp [pass,atUse,fold]
    simp only [raw,guards,both,ih,he,names]
    grind

-- The receiving function checks exactly the old obligations, the
-- introducer checks projection guards in the new expressions.
theorem source (w : World) (test : Test) (ρ σ : Sub) (t : T) (c : Nat) :
    pass w test ρ (goals w (raw σ t) c) ↔
      pass w test (run w.fam ρ ∘ σ) (goals w t c) ∧
      ∀ i ∈ names t, pass w test ρ (guards w (σ i)) := by
  have e : pass w test ρ [(raw σ t,c)] ↔
      pass w test (run w.fam ρ ∘ σ) [(t,c)] := by
    simp [pass,atUse,fold]
  simp only [goals,both,guardSub,e]; grind

-- If an instance is permitted a larger prerequisite, one uniform
-- provider per head still need not terminate. C(Box(a)) asks for
-- C(Box(Box(a))). Finite sets of ordinary call goals have no such edge.
inductive Complete : Nat → Prop
  | closed : Complete 0
  | grow (n : Nat) : Complete (n+2) → Complete (n+1)
theorem noFiniteProof (n : Nat) : ¬ Complete (n+1) := by
  have h : ∀ k, Complete k → k = 0 := by
    intro k done
    induction done with
    | closed => rfl
    | grow _ _ ih => omega
  intro ok
  have := h _ ok; omega
end Composition
end ConstraintStudy
