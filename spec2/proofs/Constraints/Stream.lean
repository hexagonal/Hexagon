import Std
namespace ConstraintStudy
namespace StreamStudy

inductive Token
 | name (x : String)
 | count (n : Nat)
 deriving Repr, DecidableEq
structure Invoice where
  ref : String
  qty : Nat
class Sink (S : Type) where
  send : S → Token → S

class Write (A : Type) where
  write : {S : Type} → [Sink S] → A → S → S

instance : Sink Nat where send n _ := n+1
instance : Sink (List Token) where send tokens token := tokens ++ [token]

instance : Write Invoice where
  write bill s := Sink.send (Sink.send s (.name bill.ref)) (.count bill.qty)
instance [Write A] : Write (List A) where
  write xs s := xs.foldl (fun t x => Write.write x t) s

-- The very same input instance is used with two different output instances.
def inspect [Write A] (a : A) : Nat × List Token :=
  (Write.write a 0, Write.write a [])

abbrev Callback (A : Type) := ∀ S : Type, A → S → (S → Token → S) → S
def emit (b : Invoice) (s : S) (f : S → Token → S) := f (f s (.name b.ref)) (.count b.qty)
def invoice : Callback Invoice := fun _ => emit
def each (c : Callback A) : Callback (List A) :=
  fun S xs s f => xs.foldl (fun t x => c S x t f) s

def agrees [Write A] (c : Callback A) :=
  ∀ (S : Type) [Sink S] (x : A) (s : S), c S x s Sink.send = Write.write x s

theorem base : agrees invoice := by intros _ _ _ _; rfl
theorem nested [Write A] (c : Callback A) (h : agrees c) : agrees (each c) := by
  intro S _ xs s
  change xs.foldl (fun t x => c S x t Sink.send) s = xs.foldl (fun t x => Write.write x t) s
  rw [show (fun t x => c S x t Sink.send) = (fun t x => Write.write x t) from
    funext (fun t => funext (fun x => h S x t))]

theorem batch : agrees (each (each invoice)) := nested _ (nested _ base)

-- The two useful implementations agree on count. The declaration alone
-- does not force that law on arbitrary authors.
def tokens (bill : Invoice) := [Token.name bill.ref, .count bill.qty]
theorem counts (xs : List Invoice) (n : Nat) :
    Write.write xs n = n + 2*xs.length := by
  change xs.foldl (fun (t : Nat) _ => t+1+1) n = _
  induction xs generalizing n with
  | nil => simp
  | cons b xs ih => rw [List.foldl_cons,ih,List.length_cons]; omega

theorem contents (xs : List Invoice) (prefixTokens : List Token) :
    Write.write xs prefixTokens = prefixTokens ++ xs.flatMap tokens := by
  change xs.foldl (fun t b => (t ++ [Token.name b.ref]) ++ [Token.count b.qty]) prefixTokens = _
  induction xs generalizing prefixTokens with
  | nil => simp
  | cons b xs ih => rw [List.foldl_cons,ih]; simp [tokens]

#guard inspect [[Invoice.mk "INV7" 3]] == (2, [.name "INV7",.count 3])
end StreamStudy
end ConstraintStudy
