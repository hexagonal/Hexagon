import Sums.Derived.Order
-- Uses Law, lex and plus from Sums.Derived.Order.
namespace CaseFirst
open Nominal
variable {A B : Type}

-- The case, compared by declaration order.
def tag : A ⊕ B → A ⊕ B → Ordering
  | .inl _, .inr _ => .lt
  | .inr _, .inl _ => .gt
  | _, _ => .eq

-- The slots. The mismatched answer is arbitrary: it is never used.
def slots (l : Law A) (r : Law B) (other : Ordering) : A ⊕ B → A ⊕ B → Ordering
  | .inl a, .inl b => l.cmp a b
  | .inr a, .inr b => r.cmp a b
  | _, _ => other

-- Ordering a union is ordering a product whose first component is the case.
theorem order (l : Law A) (r : Law B) (o : Ordering) (x y : A ⊕ B) :
    (plus l r).cmp x y = lex (tag x y) (slots l r o x y) := by
  cases x <;> cases y <;> simp [plus,rank,tag,slots,lex]

theorem equality (l : Law A) (r : Law B) (o : Ordering) (x y : A ⊕ B) :
    (plus l r).equal x y = true ↔ tag x y = .eq ∧ slots l r o x y = .eq := by
  rw [(plus l r).agree,order l r o,tieLex]

-- For ANY lawful ordering, so for records as well as unions: the only
-- equality that agrees with it is the one it came with.
theorem onlyOne (l : Law A) (custom : A → A → Bool) :
    (∀ x y, custom x y = true ↔ l.cmp x y = .eq) ↔ custom = l.equal := by
  constructor
  · intro h; funext x y
    exact Bool.eq_iff_iff.mpr ((h x y).trans (l.agree x y).symm)
  · rintro rfl; exact l.agree

-- The other direction is different. One equality has many lawful orderings,
-- for example the reversed one.
def reversed (l : Law A) : Law A where
  cmp a b := l.cmp b a
  equal := l.equal
  flip a b := l.flip b a
  chain a b c h k := l.chain c b a k h
  agree a b := by
    rw [l.agree,l.flip a b]; cases l.cmp a b <;> decide

#guard tag (.inl 1 : Nat ⊕ Nat) (.inr 0) == .lt
end CaseFirst
