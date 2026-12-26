-- A value model. I is the type of positions or labels, P their types.
-- The laws work even without finiteness. Hexagon shapes would be finite.
namespace Sums
variable {I : Type} {P : I → Type} {X A B R : Type}

def pairAll (fs : (i : I) → X → P i) (x : X) (i : I) : P i := fs i x
def casesAll (fs : (i : I) → P i → X) (s : Sigma P) : X := fs s.1 s.2

theorem product (fs : (i : I) → X → P i) (h : X → (i : I) → P i) :
    h = pairAll fs ↔ ∀ i x, h x i = fs i x := by
  constructor
  · rintro rfl i x; rfl
  · intro e; funext x i; exact e i x

theorem sum (fs : (i : I) → P i → X) (h : Sigma P → X) :
    h = casesAll fs ↔ ∀ i x, h ⟨i,x⟩ = fs i x := by
  constructor
  · rintro rfl i x; rfl
  · intro e; funext s; cases s; apply e

-- k is handled locally. The residual type cannot carry k again.
abbrev Rest (P : I → Type) (k : I) := Σ i : {i : I // i ≠ k}, P i.val

def split [DecidableEq I] (k : I) (v : Sigma P) : Sum (P k) (Rest P k) :=
  if h : v.1 = k then .inl (h ▸ v.2) else .inr ⟨⟨v.1,h⟩,v.2⟩

def join (k : I) : Sum (P k) (Rest P k) → Sigma P
  | .inl a => ⟨k,a⟩
  | .inr ⟨i,a⟩ => ⟨i.val,a⟩

theorem joinSplit [DecidableEq I] (k : I) (v : Sigma P) :
    join k (split k v) = v := by
  rcases v with ⟨i,a⟩
  by_cases h : i = k
  · subst i; simp [split,join]
  · simp [split,join,h]

theorem splitJoin [DecidableEq I] (k : I) (v : Sum (P k) (Rest P k)) :
    split k (join k v) = v := by
  rcases v with a | ⟨⟨i,h⟩,a⟩
  · simp [split,join]
  · simp [split,join,h]

-- Common data beside a choice, or in each branch.
def spread (v : X × Sum A B) : Sum (X × A) (X × B) :=
  match v.2 with
  | .inl a => .inl (v.1,a)
  | .inr b => .inr (v.1,b)

def factor : Sum (X × A) (X × B) → X × Sum A B
  | .inl (x,a) => (x,.inl a)
  | .inr (x,b) => (x,.inr b)

theorem factorSpread (v : X × Sum A B) : factor (spread v) = v := by
  rcases v with ⟨x,a|b⟩ <;> rfl

theorem spreadFactor (v : Sum (X × A) (X × B)) : spread (factor v) = v := by
  rcases v with ⟨x,a⟩ | ⟨x,b⟩ <;> rfl

-- Any outcome space R works for the eliminator. With partiality alone,
-- two given computations may have no joint strict pair with those projections.
theorem noPair :
    ¬ ∃ h : Unit → Option (Unit × Unit),
      (h ()).map Prod.fst = some () ∧ (h ()).map Prod.snd = none := by
  rintro ⟨h,h₁,h₂⟩
  cases e : h () <;> simp [e] at h₁ h₂

end Sums
