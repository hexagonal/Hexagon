import Patterns.Reconstruction
namespace Views

-- One subject position. Each row asks one resolved view for its components.
-- The accept predicate can represent a whole pattern on those components.
variable {I : Type} {P : I → Type}

structure Test {I : Type} (P : I → Type) where
  key : I
  accept : P key → Prop

-- This describes only reaching the end without an arm. NONE cannot witness
-- a mismatch. An unvisited view need not have any normal result.
def falls (r : (i : I) → Option (P i)) : List (Test P) → Prop
  | [] => True
  | a :: as => (∃ p, r a.key = some p ∧ ¬ a.accept p) ∧ falls r as

theorem pointwise (r : (i : I) → Option (P i)) (rows : List (Test P)) :
    falls r rows ↔ ∀ a ∈ rows, ∃ p, r a.key = some p ∧ ¬ a.accept p := by
  induction rows with
  | nil => simp [falls]
  | cons a as ih => simp [falls, ih]

def completeAt (rows : List (Test P)) (i : I) :=
  (∃ f, Test.mk i f ∈ rows) ∧
  ∀ p : P i, ∃ f, Test.mk i f ∈ rows ∧ f p

-- A set of unary tests prevents fallthrough for every assignment of independent
-- results iff ONE USED view's tests cover all of its own normal results.
theorem coverage (rows : List (Test P)) :
    (∀ r, ¬ falls r rows) ↔ ∃ i, completeAt rows i := by
  classical
  constructor
  · intro h
    apply Classical.byContradiction
    intro no
    have choices : ∀ i, ∃ v : Option (P i),
        ∀ f, Test.mk i f ∈ rows → ∃ p, v = some p ∧ ¬ f p := by
      intro i
      by_cases used : ∃ f, Test.mk i f ∈ rows
      · have missing : ¬ ∀ p : P i, ∃ f, Test.mk i f ∈ rows ∧ f p :=
          fun all => no ⟨i, used, all⟩
        obtain ⟨p, hp⟩ := Classical.not_forall.mp missing
        exact ⟨some p, fun f mem => ⟨p, rfl, fun yes => hp ⟨f, mem, yes⟩⟩⟩
      · exact ⟨none, fun f mem => (used ⟨f, mem⟩).elim⟩
    obtain ⟨r, hr⟩ := Classical.axiomOfChoice choices
    apply h r
    rw [pointwise]
    rintro ⟨i,f⟩ mem
    exact hr i f mem
  · rintro ⟨i, ⟨f, mem⟩, all⟩ r endReached
    have each := (pointwise r rows).mp endReached
    obtain ⟨p, hp, _⟩ := each ⟨i, f⟩ mem
    obtain ⟨g, mg, yes⟩ := all p
    obtain ⟨q, hq, no⟩ := each ⟨i, g⟩ mg
    have eq : p = q := Option.some.inj (hp.symm.trans hq)
    exact no (eq ▸ yes)

-- Two clients can see exactly the same signatures, even for two reversible
-- patterns on a two-valued type. The second pattern may invert or preserve.
def bit (flip : Bool) : Face Bool Bool where
  read x := some (x ^^ flip)
  build x := some (x ^^ flip)
  restore := by
    intro x p h
    cases Option.some.inj h
    cases x <;> cases flip <;> rfl

def eitherTrue (flip x : Bool) :=
  (bit false).read x = some true ∨ (bit flip).read x = some true

theorem two_lawful_implementations :
    (∀ x, eitherTrue true x) ∧ (∃ x, ¬ eitherTrue false x) := by
  constructor
  · intro x
    cases x
    · exact Or.inr rfl
    · exact Or.inl rfl
  · exact ⟨false, by simp [eitherTrue, bit]⟩

-- This would be missed by a rule demanding one global view throughout a match.
theorem nested (tag a b : Bool) :
    (tag = true ∧ a = true) ∨ (tag = true ∧ a = false) ∨
    (tag = false ∧ b = true) ∨ (tag = false ∧ b = false) := by
  cases tag <;> cases a <;> cases b <;> decide

end Views
