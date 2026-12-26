namespace Nominal
-- A total preorder of values with equivalence given by the domain's
-- equality. Distinct abstract values can compare equal (e.g. Dec).
structure Law (A : Type) where
  cmp : A → A → Ordering
  equal : A → A → Bool
  flip : ∀ a b, cmp b a = (cmp a b).swap
  chain : ∀ a b c, cmp a b ≠ .gt → cmp b c ≠ .gt → cmp a c ≠ .gt
  agree : ∀ a b, equal a b = true ↔ cmp a b = .eq

variable {A B : Type}
theorem reflexive (l : Law A) (a : A) : l.equal a a = true := by
  apply (l.agree a a).mpr
  have h := l.flip a a
  cases v : l.cmp a a <;> simp [v] at *

theorem comparable (l : Law A) (a b : A) : l.cmp a b ≠ .gt ∨ l.cmp b a ≠ .gt := by
  rw [l.flip a b]; cases l.cmp a b <;> decide

theorem tie (l : Law A) (a b : A) :
    l.equal a b = true ↔ l.cmp a b ≠ .gt ∧ l.cmp b a ≠ .gt := by
  rw [l.agree,l.flip a b]; cases l.cmp a b <;> decide

theorem eqTrans (l : Law A) (a b c : A) (h : l.equal a b) (k : l.equal b c) :
    l.equal a c := by
  rw [tie] at h k ⊢
  exact ⟨l.chain a b c h.1 k.1,l.chain c b a k.2 h.2⟩

def lex (x y : Ordering) := if x = .eq then y else x
theorem swapLex (x y : Ordering) : lex x.swap y.swap = (lex x y).swap := by
  cases x <;> rfl
theorem tieLex (x y : Ordering) : lex x y = .eq ↔ x = .eq ∧ y = .eq := by
  cases x <;> simp [lex]
theorem passes (x y : Ordering) (h : lex x y ≠ .gt) : x ≠ .gt := by
  rintro rfl; exact h rfl

theorem lexChain (l : Law A) (r : Law B) (a b c : A) (x y z : B)
    (h : lex (l.cmp a b) (r.cmp x y) ≠ .gt)
    (k : lex (l.cmp b c) (r.cmp y z) ≠ .gt) :
    lex (l.cmp a c) (r.cmp x z) ≠ .gt := by
  have ab := passes _ _ h
  have bc := passes _ _ k
  have ac := l.chain a b c ab bc
  by_cases q : l.cmp a c = .eq
  · have ca : l.cmp c a ≠ .gt := by rw [l.flip a c,q]; decide
    have u := (l.agree a b).mp ((tie l a b).mpr ⟨ab,l.chain b c a bc ca⟩)
    have v := (l.agree b c).mp ((tie l b c).mpr ⟨bc,l.chain c a b ca ab⟩)
    simp only [lex,u,v,q,ite_true] at h k ⊢
    exact r.chain x y z h k
  · simpa [lex,q] using ac

-- Products of slots in source declaration order.
def times (l : Law A) (r : Law B) : Law (A × B) where
  cmp a b := lex (l.cmp a.1 b.1) (r.cmp a.2 b.2)
  equal a b := l.equal a.1 b.1 && r.equal a.2 b.2
  flip a b := by rw [l.flip a.1 b.1,r.flip a.2 b.2,swapLex]
  chain a b c := lexChain l r _ _ _ _ _ _
  agree a b := by simp only [Bool.and_eq_true,l.agree,r.agree,tieLex]

-- Earlier tags on the left, all later tags on the right.
def rank (l : Law A) (r : Law B) : A ⊕ B → A ⊕ B → Ordering
  | .inl a, .inl b => l.cmp a b
  | .inr a, .inr b => r.cmp a b
  | .inl _, .inr _ => .lt
  | .inr _, .inl _ => .gt

def eqTag (l : Law A) (r : Law B) : A ⊕ B → A ⊕ B → Bool
  | .inl a, .inl b => l.equal a b
  | .inr a, .inr b => r.equal a b
  | _, _ => false

def plus (l : Law A) (r : Law B) : Law (A ⊕ B) where
  cmp := rank l r
  equal := eqTag l r
  flip a b := by cases a <;> cases b <;> simp [rank] <;> first | apply l.flip | apply r.flip
  chain a b c := by
    cases a <;> cases b <;> cases c <;> simp [rank] <;> first | apply l.chain | apply r.chain
  agree a b := by cases a <;> cases b <;> simp [rank,eqTag,l.agree,r.agree]

def noneLaw : Law Empty where
  cmp x := nomatch x
  equal x := nomatch x
  flip x := nomatch x
  chain x := nomatch x
  agree x := nomatch x

def trivialLaw (A : Type) : Law A where
  cmp _ _ := .eq
  equal _ _ := true
  flip _ _ := rfl
  chain _ _ _ _ _ := by decide
  agree _ _ := by simp

-- An arbitrary finite list of case laws is enough, including the empty
-- and single-case bases. Payloads themselves may be products.
inductive Layout where
  | leaf (A : Type) (l : Law A)
  | slots (x y : Layout)
  | choice (x y : Layout)
def Ty : Layout → Type
  | .leaf A _ => A
  | .slots x y => Ty x × Ty y
  | .choice x y => Ty x ⊕ Ty y
def derive : (s : Layout) → Law (Ty s)
  | .leaf _ l => l
  | .slots x y => times (derive x) (derive y)
  | .choice x y => plus (derive x) (derive y)

theorem differentTags (l : Law A) (r : Law B) (a : A) (b : B) :
    (plus l r).equal (.inl a) (.inr b) = false ∧
    (plus l r).cmp (.inl a) (.inr b) = .lt := ⟨rfl,rfl⟩

theorem appendCase (l : Law A) (r : Law B) (a b : A) :
    (plus l r).cmp (.inl a) (.inl b) = l.cmp a b := rfl

theorem noAgreementAcrossTags (l : Law A) (r : Law B) (a : A) (b : B)
    (custom : A ⊕ B → A ⊕ B → Bool) (h : custom (.inl a) (.inr b)) :
    ¬ (∀ x y, custom x y = true ↔ (plus l r).cmp x y = .eq) := by
  intro eq; exact Ordering.noConfusion ((eq _ _).mp h)

theorem sameAllowed (l : Law A) (r : Law B) (custom : A ⊕ B → A ⊕ B → Bool) :
    (∀ x y, custom x y = true ↔ (plus l r).cmp x y = .eq) ↔
    custom = (plus l r).equal := by
  constructor
  · intro h; funext x y
    exact Bool.eq_iff_iff.mpr ((h x y).trans ((plus l r).agree x y).symm)
  · rintro rfl; exact (plus l r).agree
end Nominal
