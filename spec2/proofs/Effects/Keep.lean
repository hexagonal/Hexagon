/- A frozen interface that keeps its references to enclosing inputs, used as the limit on a
later argument. An interface here is any function of the enclosing inputs;
`fits a f` is the chapters' pointwise comparison. One dimension, one arrow. -/
namespace Keep
abbrev Env (n : Nat) := Fin n → Bool
abbrev Face (n : Nat) := Env n → Bool
variable {n m : Nat}
def fits (a f : Face n) : Prop := ∀ x, a x → f x

/-- `setter(job)(job.render)`: the same input always fits itself. -/
theorem same (f : Face n) : fits f f := fun _ h => h

/-- An independent later argument fits only if it is silent, or the field acts anyway. -/
theorem independent (f : Face n) (q : Bool) : fits (fun _ => q) f ↔ (q → ∀ x, f x) :=
  ⟨fun h hq x => h x hq, fun h x hq => h hq x⟩

/-- A caller substitutes its own behaviours. Nothing accepted inside becomes wrong. -/
theorem substitute {a f : Face n} (h : fits a f) (s : Env m → Env n) :
    fits (fun y => a (s y)) (fun y => f (s y)) := fun y => h (s y)

/-- After substitution the later argument is checked against the actual field. If it fits,
the result's published bit covers what runs. -/
theorem safe {a f : Face n} (h : fits a f) (x : Env n) : f x = false → a x = false := by
  intro hf
  cases e : a x
  · rfl
  · exact absurd (h x e) (by simp [hf])

/-- No single bit can serve as the limit for both the same input and an independent one. -/
theorem oneBitFails : ¬ ∃ d : Bool,
    (∀ p : Bool, p → d) ∧ (∀ p q : Bool, (q → d) → (q → p)) := by
  rintro ⟨d, same, other⟩
  have t : d = true := same true rfl
  exact Bool.false_ne_true (other false true (fun _ => t) rfl)
end Keep
