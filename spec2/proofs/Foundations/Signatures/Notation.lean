import Foundations.Signatures.Headers
namespace Short.Print

-- Canonical token syntax for types in a requirement. Assume resolved
-- constructor arities and identifiers in their lexical classes.
inductive Tok
  | low (n : String) | cap (n : String) | unary (n : String)
  | kwLet | equals | unit | dots | lp | rp | lb | rb | colon | comma | arr | lt | gt
  deriving Repr, DecidableEq
open Tok
abbrev Stream := List Tok

-- Trailing comma after every final explicit entry in a closed product.
-- A tail/row emits its contents without the surrounding delimiters.
def write : Ty k → Stream
  | .var .value n => [low n]
  | .var .row n | .var .tail n => [dots,low n]
  | .atom n => [cap n]
  | .app n t => [unary n,lp] ++ write t ++ [rp]
  | .arrow a b => [lp,lp] ++ write a ++ [comma,rp,arr] ++ write b ++ [rp]
  | .record r => [lb] ++ write r ++ [rb]
  | .tuple .stop => [unit]
  | .tuple r => [lp] ++ write r ++ [rp]
  | .empty | .stop => []
  | .field n a r => [low n,colon] ++ write a ++ [comma] ++ write r
  | .lacks n r => [low "no",low n,comma] ++ write r
  | .cons a r => write a ++ [comma] ++ write r

def endTail : Stream → Option (Ty .tail × Stream)
  | dots :: low x :: rest => some (.var .tail x,rest)
  | rp :: rest => some (.stop,rp :: rest)
  | _ => none

-- Before an arrow, parentheses introduce a parameter list. Print one
-- parameter with a trailing comma. A tuple parameter keeps its own pair.
def parameter : Ty .value → Option (Ty .value)
  | .tuple (.cons a .stop) => some a
  | .tuple .. => none
  | a => some a

def read : Nat → (k : Kind) → Stream → Option (Ty k × Stream)
  | 0, _, _ => none
  | n+1, .value, ts => match ts with
    | low a :: rest => some (.var .value a, rest)
    | cap a :: rest => some (.atom a,rest)
    | unit :: rest => some (.tuple .stop,rest)
    | unary h :: lp :: rest => match read n .value rest with
      | some (a,rp :: more) => some (.app h a,more)
      | _ => none
    | lb :: rest => match read n .row rest with
      | some (r,rb :: more) => some (.record r,more)
      | _ => none
    | lp :: rest => match read n .tail rest with
      | some (r,rp :: more) => if r = .stop then none else some (.tuple r,more)
      | some (.cons a .stop,arr :: rhs) => match read n .value rhs with
        | some (b,rp :: more) => (parameter a).map fun x => (Ty.arrow x b,more)
        | _ => none
      | _ => none
    | _ => none
  | n+1, .row, ts => match ts with
    | dots :: low x :: rest => some (.var .row x,rest)
    | rb :: rest => some (.empty,rb :: rest)
    | low name :: colon :: rest => match read n .value rest with
      | some (a,rb :: more) => some (.field name a .empty,rb :: more)
      | some (a,comma :: after) => match read n .row after with
        | some (b,more) => some (.field name a b,more)
        | _ => none
      | _ => none
    | low "no" :: low name :: comma :: rest => match read n .row rest with
      | some (r,more) => some (.lacks name r,more)
      | _ => none
    | _ => none
  | n+1, .tail, ts => match read n .value ts with
    | some (a,comma :: after) => match read n .tail after with
      | some (r,more) => some (.cons a r,more)
      | none => match read n .value after with
        | some (b,rp :: more) => some (.cons a (.cons b .stop),rp :: more)
        | _ => none
    | some (a,arr :: after) => some (.cons a .stop,arr :: after)
    | _ => endTail ts

def follow : Kind → Stream → Stream
  | .value, ts => ts
  | .row, ts => rb :: ts
  | .tail, ts => rp :: ts

def depth : Ty k → Nat
  | .var .. | .atom .. | .empty | .stop => 2
  | .app _ t | .record t | .tuple t | .lacks _ t => depth t + 1
  | .arrow a b => max (depth a) (depth b) + 6
  | .field _ a b | .cons a b => max (depth a) (depth b) + 2

theorem round (t : Ty k) (after : Stream) (fuel : Nat) (h : depth t ≤ fuel) :
    read fuel k (write t ++ follow k after) = some (t,follow k after) := by
  induction t generalizing fuel after with
  | var k name =>
    simp only [depth] at h
    obtain ⟨n,rfl⟩ : ∃ n, fuel = n+1+1 := ⟨fuel-2,by omega⟩
    cases k <;> rfl
  | atom | empty | stop =>
    simp only [depth] at h
    obtain ⟨n,rfl⟩ : ∃ n, fuel = n+1+1 := ⟨fuel-2,by omega⟩
    rfl
  | app n t ih =>
    simp only [depth] at h
    cases fuel with
    | zero => omega
    | succ f =>
      simp only [write,List.append_assoc,List.cons_append,List.nil_append,follow]
      erw [read, ih (rp :: after) f (by omega)]; rfl
  | record t ih =>
    simp only [depth] at h
    cases fuel with
    | zero => omega
    | succ f =>
      simp only [write,List.append_assoc,List.cons_append,List.nil_append,follow]
      erw [read, ih after f (by omega)]; rfl
  | tuple t ih =>
    simp only [depth] at h
    cases fuel with
    | zero => omega
    | succ f =>
      have p := ih after f (by omega)
      have main (nonempty : t ≠ .stop) : read (f+1) .value (lp :: (write t ++ rp :: after)) =
          some (Ty.tuple t,after) := by
        erw [read,p]
        simp [follow,nonempty]
      cases t with
      | stop => rfl
      | _ => simpa only [write,List.append_assoc,List.cons_append,List.nil_append,follow] using main (by simp)
  | lacks x t ih =>
    simp only [depth] at h
    cases fuel with
    | zero => omega
    | succ f =>
      simp only [write,List.cons_append,List.nil_append,follow]
      erw [read,ih after f (by omega)]; rfl
  | cons a b ia ib =>
    simp only [depth] at h
    cases fuel with
    | zero => omega
    | succ f =>
      simp only [write,List.append_assoc,List.cons_append,List.nil_append,follow]
      erw [read,ia (comma :: (write b ++ rp :: after)) f (by omega)]
      simp only [follow]
      erw [ib after f (by omega)]; rfl
  | field x a b ia ib =>
    simp only [depth] at h
    cases fuel with
    | zero => omega
    | succ f =>
      simp only [write,List.append_assoc,List.cons_append,List.nil_append,follow]
      erw [read,ia (comma :: (write b ++ rb :: after)) f (by omega)]
      simp only [follow]
      erw [ib after f (by omega)]; rfl
  | arrow a b ia ib =>
    simp only [depth] at h
    obtain ⟨n,rfl⟩ : ∃ n, fuel = n+1+1+1+1+1+1 := ⟨fuel-6,by omega⟩
    have arg (rest : Stream) :
        read (n+1+1+1+1) .value (lp :: (write a ++ comma :: rp :: rest)) =
          some (Ty.tuple (.cons a .stop), rest) := by
      erw [read,read,ia (comma :: rp :: rest) (n+1+1) (by omega)]
      rfl
    simp only [write,List.append_assoc,List.cons_append,List.nil_append,follow]
    erw [read,read,arg (arr :: (write b ++ rp :: after))]
    simp only []
    erw [ib (rp :: after) (n+1+1+1+1+1) (by omega)]
    rfl
end Short.Print
